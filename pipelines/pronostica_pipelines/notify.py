"""Aviso diario por Telegram con el estado del río (no oficial).

Uso: python -m pronostica_pipelines.notify [--dry-run]
Lee artefactos ya publicados en data/published/v1 y envía un mensaje al chat configurado.
Variables de entorno: TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID (y opcional SITE_URL).
Sin credenciales: imprime el mensaje y termina con código 0 (no rompe la ingesta).
"""

from __future__ import annotations

import argparse
import json
import os
import sys
from datetime import date, timedelta
from pathlib import Path

import httpx

ROOT = Path(__file__).resolve().parents[2]
PUB = ROOT / "data" / "published" / "v1"
STATION_ID = "dmh-2000086218"
DEFAULT_SITE = "https://josepanz.github.io/pronostica-ysyry-py/"


def _load(rel: str) -> dict:
    return json.loads((PUB / rel).read_text(encoding="utf-8"))


def _fmt(v: float) -> str:
    return f"{v:.2f}".replace(".", ",")


def _value_on(obs: dict[str, float], d: date) -> float | None:
    return obs.get(d.isoformat())


def build_message(site: str = DEFAULT_SITE) -> str:
    stations = _load("stations.json")["stations"]
    st = next(s for s in stations if s["id"] == STATION_ID)
    series = _load(f"series/{STATION_ID}.json")
    obs = {o["date"]: o["value"] for o in series["observations"]}
    latest = st["latest"]
    if not latest:
        return "Pronostica Ysyry PY: sin lectura publicada para Asunción hoy."
    d = date.fromisoformat(latest["date"])
    v = latest["value"]
    lines = [f"🌊 Río Paraguay en Asunción: {_fmt(v)} m ({d.strftime('%d/%m/%Y')}, DMH)"]
    for label, days in (("24 h", 1), ("7 días", 7)):
        prev = _value_on(obs, d - timedelta(days=days))
        if prev is not None:
            diff = v - prev
            arrow = "⬆️" if diff > 0.005 else ("⬇️" if diff < -0.005 else "➡️")
            sign = "+" if diff >= 0 else "−"
            lines.append(f"{arrow} Variación {label}: {sign}{_fmt(abs(diff))} m")
    try:
        ext = _load(f"annual-extremes/{STATION_ID}.json")
        peak = max(ext["years"], key=lambda y: y["max"])
        lines.append(f"📈 Máximo histórico registrado: {_fmt(peak['max'])} m ({peak['year']}, ANNP)")
    except (FileNotFoundError, KeyError, ValueError):
        pass
    fresh = st["freshness"]["status"]
    if fresh != "fresh":
        lines.append(f"⚠️ Dato no actualizado (estado: {fresh}).")
    lines += [
        "",
        "Estimación y mapa: " + site,
        "Aviso: Pronostica Ysyry PY es una iniciativa ciudadana independiente, no oficial. "
        "Seguí las indicaciones de la DMH, la SEN y tu municipalidad. Emergencias: 911.",
    ]
    return "\n".join(lines)


def send(text: str, token: str, chat_id: str) -> None:
    r = httpx.post(
        f"https://api.telegram.org/bot{token}/sendMessage",
        json={"chat_id": chat_id, "text": text, "disable_web_page_preview": True},
        timeout=30,
    )
    if r.status_code != 200:
        # No se imprime la URL (contiene el token).
        raise RuntimeError(f"Telegram respondió {r.status_code}: {r.text[:200]}")


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--dry-run", action="store_true", help="solo imprime el mensaje")
    args = p.parse_args(argv)
    text = build_message(os.environ.get("SITE_URL", DEFAULT_SITE))
    token, chat = os.environ.get("TELEGRAM_BOT_TOKEN"), os.environ.get("TELEGRAM_CHAT_ID")
    if args.dry_run or not token or not chat:
        print(text)
        if not args.dry_run:
            print("::notice::TELEGRAM_BOT_TOKEN/TELEGRAM_CHAT_ID no definidos: aviso no enviado.")
        return 0
    send(text, token, chat)
    print("aviso de Telegram enviado")
    return 0


if __name__ == "__main__":
    sys.exit(main())
