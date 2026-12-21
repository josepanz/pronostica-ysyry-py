"""Hondonadas y acumulación de flujo (S20) con grillas sintéticas pequeñas."""

import numpy as np

from pronostica_pipelines.io import validate
from pronostica_pipelines.pluvial.ponding import (
    NODATA_CLASS,
    accumulation_classes,
    fill_and_accumulate,
    ponding_classes,
)

pytestmark = []


def _bowl() -> np.ndarray:
    """Terreno plano a 10 m con un pozo de 3×3 celdas a 8 m (profundidad 2 m), rodeado por borde bajo."""
    e = np.full((15, 15), 10.0, dtype="float32")
    e[6:9, 6:9] = 8.0
    return e


def test_fill_depth_del_pozo_y_drenaje_afuera():
    e = _bowl()
    fill, _ = fill_and_accumulate(e, np.zeros(e.shape, bool))
    depth = fill - e
    assert np.allclose(depth[6:9, 6:9], 2.0)
    assert np.allclose(depth[0:5, :], 0.0)


def test_clasificacion_y_descarte_de_manchas_chicas():
    e = _bowl()
    e[2, 2] = 8.0  # pozo de una sola celda: ruido
    fill, _ = fill_and_accumulate(e, np.zeros(e.shape, bool))
    cls, depth = ponding_classes(e, fill)
    assert (cls[6:9, 6:9] == 2).all()  # 2 m ≥ 1 m → profunda
    assert cls[2, 2] == 0
    assert depth[7, 7] == 2.0


def test_el_rio_es_desague():
    e = _bowl()
    seeds = np.zeros(e.shape, bool)
    e[7, 9] = 8.0  # canal a la misma cota que el pozo hacia una semilla
    seeds[7, 10] = True
    e[7, 10] = 7.0
    fill, _ = fill_and_accumulate(e, seeds)
    assert (fill - e)[7, 7] == 0.0  # ahora drena al río


def test_acumulacion_suma_las_celdas_aportantes():
    e = np.tile(np.linspace(20, 10, 12, dtype="float32"), (5, 1))  # pendiente hacia la derecha
    seeds = np.zeros(e.shape, bool)
    seeds[:, -1] = True
    _, acc = fill_and_accumulate(e, seeds)
    assert acc.max() >= 3
    assert acc.sum() >= acc.size  # cada celda aporta al menos a sí misma


def test_sin_dato_es_barrera_y_clase_255():
    e = _bowl()
    e[0, 0] = np.nan
    fill, acc = fill_and_accumulate(e, np.zeros(e.shape, bool))
    cls, _ = ponding_classes(e, fill)
    assert cls[0, 0] == NODATA_CLASS
    assert accumulation_classes(acc, np.isnan(fill))[0, 0] == NODATA_CLASS


def test_manifest_publicado_valida():
    import json

    from pronostica_pipelines.paths import Paths

    p = Paths().published / "pluvial" / "manifest.json"
    if p.exists():
        validate("pluvial-manifest", json.loads(p.read_text("utf-8")))
