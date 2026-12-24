"""Regenera las tablas de docs/methodology/{forecasting,validation}{,.en}.md desde data/published/v1 (JSON).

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

MODEL_LABEL_EN = {
    "persistence": "persistence",
    "persistence_trend": "persistence with trend",
    "moving_average": "moving average",
    "ridge_lags": "Ridge with lags",
    "ar": "AR",
    "hist_gradient_boosting": "HistGradientBoosting",
    "ridge_lags_capped": "Ridge with limited lags",
    "ridge_diff_capped": "Ridge on differences",
    "ar_capped": "AR with limited lags",
    "hgb_capped": "HistGradientBoosting with limited lags",
    "hgb_diff_capped": "HistGradientBoosting on differences",
}

# Motivos de retención que escribe forecast/operational.py, en español dentro del JSON publicado.
REASONS_EN = [
    (r"Nivel actual fuera del rango de entrenamiento \(máx\. entrenado (.+?) m; nivel en el origen (.+?) m\)\.",
     r"Current level outside the training range (max. trained \1 m; level at the origin \2 m)."),
    (r"Sin tramos continuos de entrenamiento suficientes\.", "Not enough continuous training stretches."),
    (r"Ventana de entrada con huecos: se necesitan (\d+) días seguidos y hay (\d+)\.",
     r"Input window has gaps: \1 consecutive days are needed and there are \2."),
    (r"La última observación es de hace (\d+) días \(máximo permitido: (\d+)\)\.",
     r"The latest observation is \1 days old (maximum allowed: \2)."),
    (r"Ningún horizonte supera las salvaguardas de habilidad y calibración\.",
     "No horizon passes the skill and calibration safeguards."),
    (r"Sin métricas de backtest para este horizonte\.", "No backtest metrics for this horizon."),
    (r"Horizonte (\d+) d: el mejor modelo no supera con claridad a la persistencia en el backtest "
     r"\(MASE (.+?) ≥ (.+?)\)\.",
     r"Horizon \1 d: the best model does not clearly beat persistence in the backtest (MASE \2 ≥ \3)."),
    (r"Datos de entrenamiento insuficientes para calibrar el intervalo\.",
     "Not enough training data to calibrate the interval."),
    (r"Horizonte (\d+) d: calibración del intervalo insuficiente\.",
     r"Horizon \1 d: insufficient interval calibration."),
]


def fmt(x: float | None, d: int = 3, lang: str = "es") -> str:
    if x is None:
        return "n/a" if lang == "en" else "n/d"
    text = f"{x:.{d}f}"
    return text if lang == "en" else text.replace(".", ",")


def reason_en(reason: str) -> str:
    """Traduce un motivo conocido; uno desconocido se deja tal cual (en español)."""
    for pattern, repl in REASONS_EN:
        if re.fullmatch(pattern, reason):
            out = re.sub(pattern, repl, reason).replace("n/d", "n/a")
            return re.sub(r"(\d),(\d)", r"\1.\2", out)
    return reason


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


def forecasting_block(paths: Paths, lang: str = "es") -> str:
    en = lang == "en"
    labels = MODEL_LABEL_EN if en else MODEL_LABEL
    lines = []
    for sid, name, ev, fc in _load(paths):
        sel = select_models(ev)
        lag = ev["protocol"]["max_lag"]
        sha = ev["data_sha256"][:12]
        lines += [
            f"#### {name} (`{sid}`, {'lags' if en else 'rezagos'} ≤ {lag} d)",
            "",
            f"{'Evaluation generated' if en else 'Evaluación generada'} {ev['generated_at']}; "
            f"`data_sha256` `{sha}…`.",
            "",
            "| h | Chosen model (backtest only) | Backtest MASE | 2025 test MASE | Test coverage | Interval |"
            if en
            else "| h | Modelo elegido (solo backtest) | MASE backtest | MASE test 2025 "
            "| Cobertura test | Intervalo |",
            "|---|---|---|---|---|---|",
        ]
        for h, s in sel.items():
            if is_calibrated(s["coverage_test"]):
                cal = "calibrated" if en else "calibrado"
            else:
                cal = "not calibrated" if en else "no calibrado"
            note = ""
            if (s["mase"] or 1) >= 0.95:
                note = (
                    "; **horizon not publishable** (MASE ≥ 0.95)"
                    if en
                    else "; **horizonte no publicable** (MASE ≥ 0,95)"
                )
            lines.append(
                f"| {h} | {labels.get(s['model'], s['model'])} | {fmt(s['mase'], lang=lang)} | "
                f"{fmt(_test_mase(ev, s['model'], h), lang=lang)} | "
                f"{fmt(s['coverage_test'], lang=lang)} | {cal}{note} |"
            )
        if fc:
            reasons = fc["withheld_reasons"]
            status = fc["status"]
            if en:
                reasons = [reason_en(r) for r in reasons]
            joined = "; ".join(reasons) or "—"
            lines += [
                "",
                f"Status as of {fc['origin_date']} (origin): **{status}**. Reasons: {joined}"
                if en
                else f"Estado al {fc['origin_date']} (origen): **{status}**. Motivos: {joined}",
                "",
            ]
        lines.append("")
    return "\n".join(lines).rstrip()


def validation_block(paths: Paths, lang: str = "es") -> str:
    en = lang == "en"
    rows = _load(paths)
    hs = rows[0][2]["protocol"]["horizons_days"] if rows else []
    head = f"| {'Station' if en else 'Estación'} | L | " + " | ".join(f"h{h}" for h in hs) + " |"
    intro = (
        "Coverage measured on **test 2025** of the p10–p90 band (nominal 0.80) of the model chosen by "
        "backtest; `*` = outside 0.80 ± 0.05 (published as «intervalo no calibrado», "
        '"uncalibrated interval").'
        if en
        else "Cobertura medida en **test 2025** de la banda p10–p90 (nominal 0,80) del modelo elegido por "
        "backtest; `*` = fuera de 0,80 ± 0,05 (se publica como «intervalo no calibrado»)."
    )
    lines = [intro, "", head, "|---|---|" + "---|" * len(hs)]
    for _sid, name, ev, _fc in rows:
        sel = select_models(ev)
        cells = []
        for h in hs:
            c = sel.get(h, {}).get("coverage_test")
            cells.append(fmt(c, 2, lang) + ("" if is_calibrated(c) else "*"))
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
    for lang, suffix in (("es", ".md"), ("en", ".en.md")):
        replace_block(docs / f"forecasting{suffix}", "operational-models", forecasting_block(paths, lang))
        replace_block(docs / f"validation{suffix}", "operational-coverage", validation_block(paths, lang))
    print("docs regeneradas")
    return 0


if __name__ == "__main__":
    sys.exit(main())
