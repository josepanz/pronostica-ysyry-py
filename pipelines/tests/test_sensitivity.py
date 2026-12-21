"""Sensibilidad rnl vs sat sin red. Series SINTÉTICAS (synthetic: true) escritas a mano."""

from datetime import date

import numpy as np

from pronostica_pipelines import sensitivity as s
from pronostica_pipelines.adapters import chirps


def _series(values: dict[str, float]) -> dict[str, float]:
    return values  # synthetic: true


def test_variant_cfg_deriva_urls():
    base = {
        "base_url": "https://x/daily/final/rnl",
        "file_pattern": "{year}/chirps-v3.0.rnl.{year}.{month:02d}.{day:02d}.tif",
    }
    sat = s.variant_cfg(base, "sat")
    assert sat["base_url"].endswith("/daily/final/sat") and ".sat." in sat["file_pattern"]
    pre = s.variant_cfg(base, "sat", product="prelim")
    assert pre["base_url"].endswith("/daily/prelim/sat") and ".prelim." in pre["file_pattern"]


def test_compare_series_identicas():
    a = {f"2025-01-{d:02d}": float(d % 7) for d in range(1, 32)}
    r = s.compare(a, dict(a))
    assert r["days"] == 31 and r["mae_mm_day"] == 0 and r["pearson_daily"] == 1.0
    assert r["wet_day_agreement_pct"] == 100.0 and r["ratio_total_b_over_a"] == 1.0


def test_compare_mismo_total_de_pentada_distinto_reparto():
    # synthetic: true — dos repartos del mismo total de pentada: difieren por día, no por pentada
    a, b = {}, {}
    for p in range(6):
        for k in range(5):
            day = p * 5 + k + 1
            a[f"2025-01-{day:02d}"] = 10.0 if k == 0 else 0.0
            b[f"2025-01-{day:02d}"] = 2.0
    for day in (31,):
        a[f"2025-01-{day:02d}"] = 0.0
        b[f"2025-01-{day:02d}"] = 0.0
    r = s.compare(a, b)
    assert r["pentads_complete"] == 6
    assert r["max_abs_pentad_diff_mm"] == 0.0 and r["mean_abs_pentad_diff_mm"] == 0.0
    assert r["mae_mm_day"] > 0 and r["heavy_days_a"] == 0 and r["wet_days_b"] > r["wet_days_a"]
    assert r["months_complete"] == 1


def test_compare_ignora_dias_no_comunes_y_vacio():
    assert s.compare({"2025-01-01": 1.0}, {"2025-01-02": 1.0}) == {"days": 0}
    r = s.compare({"2025-01-01": 1.0, "2025-01-02": 2.0}, {"2025-01-02": 4.0})
    assert r["days"] == 1 and r["mean_diff_mm_day"] == 2.0


def test_ranks_empates_promediados():
    assert list(s._ranks(np.array([0.0, 0.0, 5.0, 1.0]))) == [1.5, 1.5, 4.0, 3.0]


def test_pentad_key_sexta_pentada():
    assert s.pentad_key(date(2025, 1, 5)) == (2025, 1, 0)
    assert s.pentad_key(date(2025, 1, 31)) == (2025, 1, 5)
    assert s._block_len((2025, 2, 5), s.pentad_key) == 3  # 26-28 de febrero


def test_fetch_series_omite_fallas_y_sin_dato():
    area = {"id": "a", "bbox": [-57.75, -25.40, -57.35, -25.05]}
    w = chirps.cell_window(area["bbox"], *chirps.grid_params())

    def factory(ds, windows):
        def read(d):
            if d.day == 2:
                raise OSError("sin archivo")
            val = -9999.0 if d.day == 3 else float(d.day)
            return {"a": np.full((w.height, w.width), val, dtype="float32")}

        return read

    out = s.fetch_series(
        {"nodata": -9999, "workers": 2},
        area,
        [date(2025, 1, d) for d in (1, 2, 3, 4)],
        factory,
        sleep=lambda _: None,
    )
    assert out == {"2025-01-01": 1.0, "2025-01-04": 4.0}
