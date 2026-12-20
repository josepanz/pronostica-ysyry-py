"""CHIRPS sin red. Raster SINTÉTICO (synthetic: true): grilla global p05, valores puestos a mano."""

from datetime import UTC, date, datetime

import numpy as np
import pytest
import rasterio
from rasterio.transform import from_origin

from pronostica_pipelines import chirps as ingest
from pronostica_pipelines.adapters import chirps
from pronostica_pipelines.io import ContractError, read_json, validate
from pronostica_pipelines.paths import Paths

BBOX = [-57.75, -25.40, -57.35, -25.05]


def test_cell_window_piloto_8x7():
    w = chirps.cell_window(BBOX, *chirps.grid_params())
    assert (w.col_off, w.row_off, w.width, w.height) == (2445, 1501, 8, 7)


def test_cell_window_bbox_sin_centros():
    with pytest.raises(ValueError):
        chirps.cell_window([-57.74, -25.01, -57.73, -25.00], *chirps.grid_params())


def test_areal_mean_ignora_nodata_y_negativos():
    a = np.array([[1.0, 3.0], [-9999.0, -1.0]])
    assert chirps.areal_mean(a, -9999) == (2.0, 2)
    assert chirps.areal_mean(np.full((2, 2), -9999.0), -9999) is None


def _synthetic_cog(path, window, values):
    """synthetic: true — raster global 7200×2000 de ceros con `values` en la ventana."""
    data = np.zeros((2000, 7200), dtype="float32")
    r, c = window.row_off, window.col_off
    data[r : r + window.height, c : c + window.width] = values
    with rasterio.open(
        path, "w", driver="GTiff", width=7200, height=2000, count=1, dtype="float32",
        crs="EPSG:4326", transform=from_origin(-180, 50, 0.05, 0.05), compress="lzw", tiled=True,
        blockxsize=256, blockysize=256, nodata=None,
    ) as ds:  # fmt: skip
        ds.write(data, 1)


def test_reader_lee_ventana_de_raster_sintetico(tmp_path):
    w = chirps.cell_window(BBOX, *chirps.grid_params())
    vals = np.full((w.height, w.width), 4.0, dtype="float32")
    vals[0, 0] = -9999
    _synthetic_cog(tmp_path / "chirps-v2.0.2021.01.02.cog", w, vals)
    cfg = {"base_url": str(tmp_path), "file_pattern": "chirps-v2.0.{year}.{month:02d}.{day:02d}.cog"}
    cells = chirps.make_reader(cfg, {"a": w})(date(2021, 1, 2))["a"]
    assert cells.shape == (7, 8)
    assert chirps.areal_mean(cells, -9999) == (4.0, 55)


def test_list_year_parsea_indice():
    import httpx

    html = '<a href="chirps-v2.0.2021.01.01.cog">x</a><a href="chirps-v2.0.2021.01.03.cog">y</a>'
    client = httpx.Client(transport=httpx.MockTransport(lambda r: httpx.Response(200, text=html)))
    cfg = {"base_url": "https://example.test/cogs"}
    assert chirps.list_year(cfg, 2021, client) == {date(2021, 1, 1), date(2021, 1, 3)}
    nf = httpx.Client(transport=httpx.MockTransport(lambda r: httpx.Response(404)))
    assert chirps.list_year(cfg, 2099, nf) == set()


def test_compute_gaps():
    assert ingest.compute_gaps(["2021-01-02", "2021-01-05"], "2021-01-01") == [
        {"from": "2021-01-01", "to": "2021-01-01"},
        {"from": "2021-01-03", "to": "2021-01-04"},
    ]
    assert ingest.compute_gaps([], "2021-01-01") == []


def _cfg():
    return {
        "dataset": {"id": "chirps-test", "version": "CHIRPS v2.0 final (test)", "start": "2021-01-01",
                    "nodata": -9999, "pause_seconds": 0},
        "areas": [{"id": "area-test", "name": "t", "bbox": BBOX}],
    }  # fmt: skip


def _run(tmp_path, avail, fail=()):
    calls = []

    def factory(ds, windows):
        def read(d):
            calls.append(d)
            if d in fail:
                raise OSError("boom")
            return {"area-test": np.full((7, 8), float(d.day), dtype="float32")}

        return read

    run = ingest.ingest_chirps(
        Paths(tmp_path), cfg=_cfg(), lister=lambda ds, y: {d for d in avail if d.year == y},
        reader_factory=factory, clock=lambda: datetime(2021, 2, 1, tzinfo=UTC), sleep=lambda s: None,
        today=date(2021, 2, 1),
    )  # fmt: skip
    return run, calls


def test_ingest_incremental_idempotente_y_contrato(tmp_path):
    (tmp_path / "ingestion").mkdir(parents=True)
    avail = {date(2021, 1, 1), date(2021, 1, 2), date(2021, 1, 5)}
    run, calls = _run(tmp_path, avail)
    assert run["status"] == "success" and len(calls) == 3
    doc = read_json(Paths(tmp_path).published / "rain" / "area-test.json")
    validate("rain-series", doc)
    assert [o["value"] for o in doc["observations"]] == [1.0, 2.0, 5.0]
    assert doc["gaps"] == [{"from": "2021-01-03", "to": "2021-01-04"}]
    csv = (Paths(tmp_path).published / "rain" / "area-test.csv").read_text("utf-8").splitlines()
    assert csv[0] == "date,value,unit,cells_used,source_dataset"
    assert csv[1] == "2021-01-01,1.0,mm,56,chirps-test"
    run2, calls2 = _run(tmp_path, avail | {date(2021, 1, 6)})
    assert calls2 == [date(2021, 1, 6)] and run2["records_written"] == 1


def test_ingest_falla_parcial_no_pierde_datos(tmp_path):
    avail = {date(2021, 1, 1), date(2021, 1, 2)}
    run, _ = _run(tmp_path, avail, fail={date(2021, 1, 2)})
    assert run["status"] == "partial" and "boom" in run["error_message"]
    doc = read_json(Paths(tmp_path).published / "rain" / "area-test.json")
    assert [o["date"] for o in doc["observations"]] == ["2021-01-01"]


def test_contrato_rechaza_extras_y_unidad():
    doc = {
        "area_id": "a", "source_id": "chirps", "dataset_version": "v", "unit": "mm",
        "aggregation": "areal_mean", "time_resolution": "P1D", "bbox": BBOX,
        "observations": [], "gaps": [], "limitations": [],
    }  # fmt: skip
    validate("rain-series", doc)
    with pytest.raises(ContractError):
        validate("rain-series", {**doc, "extra": 1})
    with pytest.raises(ContractError):
        validate("rain-series", {**doc, "unit": "m"})
