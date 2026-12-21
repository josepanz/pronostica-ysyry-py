import io
import json
import zipfile
from datetime import UTC, datetime
from pathlib import Path

import pytest
import shapefile

from pronostica_pipelines.adapters import hydro_siaguapy as s
from pronostica_pipelines.hydro_siaguapy import ingest_hydro_siaguapy
from pronostica_pipelines.io import read_json, validate

FIXTURE = Path(__file__).parent / "fixtures" / "siaguapy_synthetic.json"
pytestmark = pytest.mark.synthetic_fixture
PRJ = (
    'PROJCS["WGS_1984_UTM_Zone_21S",GEOGCS["GCS_WGS_1984",DATUM["D_WGS_1984",SPHEROID["WGS_1984",6378137.0,298.257223563]],'
    'PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]],PROJECTION["Transverse_Mercator"],'
    'PARAMETER["False_Easting",500000.0],PARAMETER["False_Northing",10000000.0],PARAMETER["Central_Meridian",-57.0],'
    'PARAMETER["Scale_Factor",0.9996],PARAMETER["Latitude_Of_Origin",0.0],UNIT["Meter",1.0]]'
)


@pytest.fixture
def spec() -> dict:
    d = json.loads(FIXTURE.read_text("utf-8"))
    assert d["synthetic"] is True
    return d


def make_zip(items: list[dict], kind: str, prj: str = PRJ, sub: str = "Carpeta Ñ") -> bytes:
    shp, shx, dbf = io.BytesIO(), io.BytesIO(), io.BytesIO()
    with shapefile.Writer(
        shp=shp, shx=shx, dbf=dbf, shapeType=shapefile.POLYGON if kind == "poly" else shapefile.POLYLINE
    ) as w:
        w.encoding = "utf-8"
        for k, v in items[0]["attrs"].items():
            if isinstance(v, float):
                w.field(k, "N", 18, 4)
            elif isinstance(v, int):
                w.field(k, "N", 10, 0)
            else:
                w.field(k, "C", 60)
        for it in items:
            if kind == "poly":
                w.poly([it["ring"]])
            else:
                w.line([it["line"]])
            w.record(*it["attrs"].values())
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w") as z:
        z.writestr(f"{sub}/capa.shp", shp.getvalue())
        z.writestr(f"{sub}/capa.shx", shx.getvalue())
        z.writestr(f"{sub}/capa.dbf", dbf.getvalue())
        z.writestr(f"{sub}/capa.prj", prj)
        z.writestr(f"{sub}/capa.cpg", "UTF-8")
        z.writestr("../escape.txt", "no debe extraerse")
    return out.getvalue()


def fake_fetch(spec):
    zips = {
        "unidades": make_zip(spec["unidades"], "poly"),
        "cuencas": make_zip(spec["cuencas"], "poly"),
        "hidrologia": make_zip(spec["hidrologia"], "line"),
    }
    return lambda key: zips[key]


def test_title_name():
    assert s.title_name("ARROYO MBOI'Y") == "Arroyo Mboi'y"
    assert s.title_name("ARROYO YUQUYRY-MI") == "Arroyo Yuquyry-Mi"
    assert s.title_name("Cuenca Arroyo Itay") == "Cuenca Arroyo Itay"  # ya en formato mixto
    assert s.title_name("ARROYO ROJAS CA\ufffdADA") == ""  # corrupto en la fuente: no se adivina
    assert s.title_name("  ") == ""


def test_extract_ignora_rutas_y_exige_shp(tmp_path):
    base = s.extract_shapefile(
        make_zip([{"ring": [[0, 0], [1, 0], [1, 1], [0, 0]], "attrs": {"A": 1}}], "poly"), tmp_path / "x"
    )
    assert base.name == "capa" and (tmp_path / "x" / "capa.dbf").exists()
    assert not (tmp_path / "escape.txt").exists()
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("a.txt", "x")
    with pytest.raises(ValueError, match="ningún .shp"):
        s.extract_shapefile(buf.getvalue(), tmp_path / "y")


def test_crs_inesperado_falla(tmp_path, spec):
    z = make_zip(spec["unidades"], "poly", prj='GEOGCS["GCS_WGS_1984"]')
    base = s.extract_shapefile(z, tmp_path)
    with pytest.raises(ValueError, match="CRS inesperado"):
        list(s.read_records(base))


def test_reproyeccion_a_wgs84(tmp_path, spec):
    base = s.extract_shapefile(make_zip(spec["hidrologia"], "line"), tmp_path)
    g, rec = next(iter(s.read_records(base)))
    lon, lat = g.coords[0]
    assert (round(lon, 2), round(lat, 2)) == (-57.60, -25.30) and rec["NOMBRE"] == "ARROYO MBOI'Y"


def test_features_de_cuencas_y_unidades(tmp_path, spec):
    ub = s.extract_shapefile(make_zip(spec["unidades"], "poly"), tmp_path / "u")
    cb = s.extract_shapefile(make_zip(spec["cuencas"], "poly"), tmp_path / "c")
    (u,) = s.unit_features(s.read_records(ub))
    assert u["properties"] == {
        "id": "uh/0",
        "kind": "unidad-hidrografica",
        "name": "Unidad Sintetica",
        "code": "7",
    }
    c = s.basin_features(s.read_records(cb))
    assert c[0]["properties"] == {
        "id": "cuenca/0",
        "kind": "cuenca",
        "name": "Cuenca Arroyo Sintético",
        "code": "871",
    }
    assert c[1]["properties"] == {
        "id": "cuenca/1",
        "kind": "cuenca",
        "code": "87",
    }  # sin nombre: no se inventa
    ring = c[0]["geometry"]["coordinates"][0]
    assert ring[0] == ring[-1] and all(-58 < x < -57 and -26 < y < -25 for x, y in ring)


def test_red_hidrica_recorta_al_bbox(tmp_path, spec):
    base = s.extract_shapefile(make_zip(spec["hidrologia"], "line"), tmp_path)
    feats, st = s.watercourse_features(s.read_records(base), [-57.75, -25.40, -57.35, -25.05])
    assert [f["properties"]["id"] for f in feats] == ["hid/0", "hid/1"]  # el río fuera del piloto no entra
    assert feats[0]["properties"]["name"] == "Arroyo Mboi'y" and "name" not in feats[1]["properties"]
    assert st == {"con_nombre": 1, "sin_nombre": 1, "ilegible": 0}
    for f in feats:
        for x, y in f["geometry"]["coordinates"]:
            assert -57.75 <= x <= -57.35 and -25.40 <= y <= -25.05


def test_ingest_manifests_validos_y_descarga_unica(paths, spec):
    calls: list[str] = []
    inner = fake_fetch(spec)

    def fetch(key):
        calls.append(key)
        return inner(key)

    now = datetime(2026, 12, 21, 12, 0, tzinfo=UTC)
    ms = ingest_hydro_siaguapy(paths, fetch=fetch, now=now)
    assert [m["layer_id"] for m in ms] == ["siaguapy-unidades", "siaguapy-cuencas", "siaguapy-hidro-pilot"]
    for m in ms:
        validate("hydro-layer", m)
        assert m["source_id"] == "siaguapy-mades" and m["attribution"].startswith("Fuente: MADES – SIAGUAPY")
        assert "Sin licencia explícita" in m["license"] and "sha256 del ZIP" in m["query"]
        f = m["files"][0]
        assert (paths.published / f["path"]).stat().st_size == f["bytes"]
    assert sorted(calls) == ["cuencas", "hidrologia", "unidades"]
    ingest_hydro_siaguapy(paths, fetch=fetch, now=now)  # reutiliza data/raw/siaguapy: no vuelve a descargar
    assert len(calls) == 3
    ingest_hydro_siaguapy(paths, fetch=fetch, now=now, refresh=True)
    assert len(calls) == 6
    pilot = read_json(paths.published / "hydro" / "siaguapy-hidro-pilot.manifest.json")
    assert pilot["bbox"] == [-57.75, -25.4, -57.35, -25.05] and pilot["feature_count"] == 2
    assert any("sin nombre" in x for x in pilot["limitations"])


def test_falla_se_registra_y_no_publica(paths):
    def boom(key):
        raise RuntimeError("sin red")

    with pytest.raises(RuntimeError):
        ingest_hydro_siaguapy(paths, fetch=boom, now=datetime(2026, 12, 21, tzinfo=UTC))
    assert not (paths.published / "hydro").exists()
    runs = read_json(paths.published / "ingestion" / "runs.json")
    assert runs["runs"][-1]["status"] == "failed"
