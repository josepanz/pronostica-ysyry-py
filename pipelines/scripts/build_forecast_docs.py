"""Regenera las tablas de docs/methodology/{forecasting,validation}.md desde data/published/v1 (JSON).

Uso: python pipelines/scripts/build_forecast_docs.py
Reemplaza el contenido entre `<!-- BEGIN GENERATED: x -->` y `<!-- END GENERATED: x -->`. Nada se copia a mano.
"""

from __future__ import annotations

import json
import re
import sys

from pronostica_pipelines.forecast.conclusion import MODEL_LABEL
from pronostica_pipelines.forecast.operational import is_calibrated, select_models
from pronostica_pipelines.paths import REPO_ROOT, Paths


def fmt(x: float | None, d: int = 3) -> str:
    return "n/d" if x is None else f"{x:.{d}f}".replace(".", ",")


def _load(paths: Paths):
    out = []
    st = {s["id"]: s["name"] for s in json.loads((paths.published / "stations.json").read_text("utf-8"))["stations"]}
    for p in sorted((paths.published / "evaluation").glob("*.operational.json")):
        ev = json.loads(p.read_text("utf-8"))
        fcp = paths.published / "forecasts" / ev["station_id"] / "latest.json"
        fc = json.loads(fcp.read_text("utf-8")) if fcp.exists() else None
        out.append((ev["station_id"], st.get(ev["station_id"], ev["station_id"]), ev, fc))
    return out


def _test_mase(ev: dict, model: str, h: int) -> float | None:
    m = next(
        (m for m in ev["metrics"]
         if m["period"] == "test" and m["subset"] == "all" and m["model"] == model and m["horizon"] == h),
        None,
    )  # fmt: skip
    return m["mase"] if m else None


def forecasting_block(paths: Paths) -> str:
    lines = []
    for sid, name, ev, fc in _load(paths):
        sel = select_models(ev)
        lines += [
            f"#### {name} (`{sid}`, rezagos ≤ {ev['protocol']['max_lag']} d)",
            "",
            f"Evaluación generada {ev['generated_at']}; `data_sha256` `{ev['data_sha256'][:12]}…`.",
            "",
            "| h | Modelo elegido (solo backtest) | MASE backtest | MASE test 2025 | Cobertura test | Intervalo |",
            "|---|---|---|---|---|---|",
        ]
        for h, s in sel.items():
            cal = "calibrado" if is_calibrated(s["coverage_test"]) else "no calibrado"
            note = "; **horizonte no publicable** (MASE ≥ 0,95)" if (s["mase"] or 1) >= 0.95 else ""
            lines.append(
                f"| {h} | {MODEL_LABEL.get(s['model'], s['model'])} | {fmt(s['mase'])} | "
                f"{fmt(_test_mase(ev, s['model'], h))} | {fmt(s['coverage_test'])} | {cal}{note} |"
            )
        if fc:
            reasons = "; ".join(fc["withheld_reasons"]) or "—"
            lines += ["", f"Estado al {fc['origin_date']} (origen): **{fc['status']}**. Motivos: {reasons}", ""]
        lines.append("")
    return "\n".join(lines).rstrip()


def validation_block(paths: Paths) -> str:
    rows = _load(paths)
    hs = rows[0][2]["protocol"]["horizons_days"] if rows else []
    head = "| Estación | L | " + " | ".join(f"h{h}" for h in hs) + " |"
    lines = [
        "Cobertura medida en **test 2025** de la banda p10–p90 (nominal 0,80) del modelo elegido por backtest; "
        "`*` = fuera de 0,80 ± 0,05 (se publica como «intervalo no calibrado»).",
        "",
        head,
        "|---|---|" + "---|" * len(hs),
    ]
    for _sid, name, ev, _fc in rows:
        sel = select_models(ev)
        cells = []
        for h in hs:
            c = sel.get(h, {}).get("coverage_test")
            cells.append(fmt(c, 2) + ("" if is_calibrated(c) else "*"))
        lines.append(f"| {name} | {ev['protocol']['max_lag']} | " + " | ".join(cells) + " |")
    return "\n".join(lines)


def replace_block(path, key: str, body: str) -> None:
    text = path.read_text("utf-8")
    pat = re.compile(rf"(<!-- BEGIN GENERATED: {key} -->\n).*?(\n<!-- END GENERATED: {key} -->)", re.S)
    if not pat.search(text):
        raise SystemExit(f"{path}: faltan los marcadores de {key}")
    path.write_text(pat.sub(lambda m: m.group(1) + body + m.group(2), text), encoding="utf-8", newline="\n")


def main() -> int:
    paths = Paths()
    docs = REPO_ROOT / "docs" / "methodology"
    replace_block(docs / "forecasting.md", "operational-models", forecasting_block(paths))
    replace_block(docs / "validation.md", "operational-coverage", validation_block(paths))
    print("docs regeneradas")
    return 0


if __name__ == "__main__":
    sys.exit(main())
