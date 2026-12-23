"""Aviso diario por Telegram con el estado del río (no oficial).

Uso: python -m pronostica_pipelines.notify [--dry-run]
Lee artefactos ya publicados en data/published/v1 y envía un mensaje al chat configurado.
Variables de entorno: TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID (y opcional SITE_URL).
Sin credenciales: imprime el mensaje y termina con código 0 (no rompe la ingesta).
"""

from __future__ import annotations

import argparse
import json
import math
import os
import sys
from datetime import UTC, date, timedelta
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


# Gran Asunción (centro). Punto genérico, no es una vivienda.
RAIN_POINT = (-25.28, -57.63)
OPEN_METEO = "https://api.open-meteo.com/v1/forecast"
# Mismos umbrales que la web (apps/web/lib/citizen/rain.ts): generales y NO oficiales (ETCCDI R20mm, AMS 7,6 mm/h,
# 50 mm = orden de los avisos recientes de la DMH, 50 % de probabilidad). La DMH no publica un umbral local único.
HEAVY_DAY_MM, VERY_HEAVY_DAY_MM, HEAVY_HOUR_MM, LIKELY_PCT = 20.0, 50.0, 7.6, 50
RAIN_DAYS = 5
DAYS_ES = ["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"]
USER_AGENT = "PronosticaYsyryPY/0.1 (+https://github.com/josepanz/pronostica-ysyry-py)"


def fetch_rain_forecast(client: httpx.Client | None = None) -> dict | None:
    """Una sola consulta a Open-Meteo (CC BY 4.0); None si falla (el aviso sale igual, sin lluvia)."""
    try:
        r = (client or httpx).get(
            OPEN_METEO,
            params={
                "latitude": RAIN_POINT[0], "longitude": RAIN_POINT[1], "timezone": "America/Asuncion",
                "daily": "precipitation_sum,precipitation_probability_max", "hourly": "precipitation",
                "forecast_days": RAIN_DAYS + 1,
            },
            headers={"User-Agent": USER_AGENT},
            timeout=20,
        )  # fmt: skip
        r.raise_for_status()
        return r.json()
    except Exception:
        return None


def heavy_rain_lines(fc: dict | None) -> list[str]:
    """Aviso de lluvia fuerte en los próximos días para Gran Asunción (vacío si no hay o no se pudo consultar)."""
    if not fc:
        return []
    try:
        daily, hourly = fc["daily"], fc["hourly"]
        max_hour: dict[str, float] = {}
        for t, v in zip(hourly["time"], hourly["precipitation"], strict=False):
            if v is not None:
                max_hour[t[:10]] = max(max_hour.get(t[:10], 0.0), v)
        out = []
        for d, mm, p in zip(daily["time"], daily["precipitation_sum"], daily["precipitation_probability_max"], strict=False):
            if mm is None or (p is not None and p < LIKELY_PCT):
                continue
            if mm >= HEAVY_DAY_MM or max_hour.get(d, 0.0) >= HEAVY_HOUR_MM:
                wd = DAYS_ES[date.fromisoformat(d).weekday()]
                tag = "muy fuerte" if mm >= VERY_HEAVY_DAY_MM else "fuerte"
                prob = "" if p is None else f", {p:.0f} % de probabilidad"
                out.append(f"{wd} {date.fromisoformat(d).strftime('%d/%m')}: lluvia {tag} (~{mm:.0f} mm{prob})")
        if not out:
            return []
        return [
            "🌧️ Lluvia fuerte pronosticada en Gran Asunción: " + "; ".join(out[:3]) + ". Las calles pueden anegarse aunque el río no llegue.",
            "Pronóstico del modelo Open-Meteo (CC BY 4.0), no oficial; umbrales generales, no de la DMH.",
        ]
    except (KeyError, ValueError, TypeError):
        return []


def outlook_line(doc: dict | None, today: date) -> str | None:
    """Una línea de la perspectiva estacional publicada (None si no hay una vigente)."""
    if not doc or doc.get("status") != "published" or not doc.get("rows"):
        return None
    rows = doc["rows"]
    try:
        if (today - date.fromisoformat(doc["generated_at"][:10])).days > 7:
            return None
        target = today + timedelta(days=30)
        row = next((r for r in rows if r[0] == target.isoformat()), None) or rows[min(29, len(rows) - 1)]
        d, _h, p10, p50, p90 = row[:5]
        return (
            f"🔭 Perspectiva experimental (muy incierta): hacia el {date.fromisoformat(d).strftime('%d/%m')}, lo más probable "
            f"{_fmt(p50)} m (10–90 %: {_fmt(p10)}–{_fmt(p90)} m). Experimental, no oficial; el modelo se reentrena cada día."
        )
    except (KeyError, ValueError, TypeError, IndexError):
        return None


OBSERVED_RADIUS_KM = 25.0  # misma regla que la web (apps/web/lib/emas/nearby.ts)
OBSERVED_MAX_AGE_DAYS = 1  # el latest.json de las EMAS debe ser de hoy o ayer


def _km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    p1, p2 = math.radians(lat1), math.radians(lat2)
    a = math.sin((p2 - p1) / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(math.radians(lon2 - lon1) / 2) ** 2
    return 6371.0 * 2 * math.asin(math.sqrt(a))


def observed_rain_line(latest: dict | None, catalog: dict | None, today: date, point: tuple[float, float] = RAIN_POINT) -> str | None:
    """Lluvia MEDIDA (estación automática de la DMH) cerca de Gran Asunción: ayer y lo que va de hoy.

    No hay «últimas 24 h» exactas: la DMH publica totales por día local (docs/data-sources/dmh-emas.md). Elige la estación
    más cercana (≤ 25 km) que tenga el total de ayer; devuelve None si no hay datos recientes o ninguna estación sirve."""
    if not latest or not catalog:
        return None
    try:
        if (today - date.fromisoformat(latest["today"])).days > OBSERVED_MAX_AGE_DAYS:
            return None
        meta = {s["code"]: s for s in catalog["stations"]}
        best = None
        for s in latest["stations"]:
            m = meta.get(s["code"])
            if not m or s["yesterday_mm"] is None:
                continue
            km = _km(point[0], point[1], m["lat"], m["lon"])
            if km <= OBSERVED_RADIUS_KM and (best is None or km < best[0]):
                best = (km, m, s)
        if best is None:
            return None
        km, m, s = best
        yd, td = s["yesterday_mm"], s["today_mm"]
        parts = ["ayer " + ("sin lluvia registrada" if yd == 0 else f"{_fmt(yd).rstrip('0').rstrip(',')} mm")]
        if td is not None:
            parts.append("hoy, hasta ahora, " + ("sin lluvia registrada" if td == 0 else f"{_fmt(td).rstrip('0').rstrip(',')} mm"))
        return (
            f"📏 Lluvia medida cerca de Gran Asunción (estación automática de la DMH «{m['name']}», a {km:.0f} km): "
            + "; ".join(parts) + ". Dato crudo de la estación, sin control de calidad."
        )
    except (KeyError, ValueError, TypeError):
        return None


def build_message(site: str = DEFAULT_SITE, rain: dict | None = None, today: date | None = None) -> str:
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
    try:
        ol = outlook_line(_load(f"outlook/{STATION_ID}.json"), today or date.today())
    except (FileNotFoundError, ValueError):
        ol = None
    if ol:
        lines.append(ol)
    try:
        obs_line = observed_rain_line(_load("emas/latest.json"), _load("emas/stations.json"), today or date.today())
    except (FileNotFoundError, ValueError):
        obs_line = None
    if obs_line:
        lines += ["", obs_line]
    rl = heavy_rain_lines(rain)
    if rl:
        lines += ["", *rl]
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


STATE_REL = "notify/state.json"
PY_TZ_OFFSET_H = -3  # Paraguay (UTC−3), para decidir «hoy»


def latest_dmh_date() -> str | None:
    st = next(s for s in _load("stations.json")["stations"] if s["id"] == STATION_ID)
    return (st.get("latest") or {}).get("date")


def should_send(latest: str | None, state: dict, today_local: date, allow_stale: bool) -> tuple[bool, str]:
    """Un aviso por fecha de dato: no repite la misma lectura; espera la lectura de hoy salvo `allow_stale`."""
    if not latest:
        return False, "sin lectura publicada"
    if state.get("sent_for_date") == latest:
        return False, f"ya se avisó la lectura del {latest}"
    if latest < today_local.isoformat() and not allow_stale:
        return False, f"la última lectura es del {latest}; se espera la de hoy ({today_local.isoformat()})"
    if allow_stale and state.get("sent_on") == today_local.isoformat():
        return False, "ya se envió un aviso hoy"
    return True, "ok"


def main(argv: list[str] | None = None) -> int:
    from datetime import datetime

    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--dry-run", action="store_true", help="solo imprime el mensaje")
    p.add_argument("--no-rain", action="store_true", help="no consulta Open-Meteo (sin aviso de lluvia fuerte)")
    p.add_argument("--once-per-date", action="store_true", help="no repite una lectura ya avisada (estado en notify/state.json)")
    p.add_argument("--allow-stale", action="store_true", help="con --once-per-date: avisa aunque no haya lectura de hoy (última corrida del día)")
    args = p.parse_args(argv)
    today_local = (datetime.now(UTC) + timedelta(hours=PY_TZ_OFFSET_H)).date()
    state_path = PUB / STATE_REL
    state = json.loads(state_path.read_text(encoding="utf-8")) if state_path.exists() else {}
    latest = latest_dmh_date()
    if args.once_per_date:
        ok, why = should_send(latest, state, today_local, args.allow_stale)
        if not ok:
            print(f"aviso no enviado: {why}")
            return 0
    text = build_message(os.environ.get("SITE_URL", DEFAULT_SITE), rain=None if args.no_rain else fetch_rain_forecast())
    token, chat = os.environ.get("TELEGRAM_BOT_TOKEN"), os.environ.get("TELEGRAM_CHAT_ID")
    if args.dry_run or not token or not chat:
        print(text)
        if not args.dry_run:
            print("::notice::TELEGRAM_BOT_TOKEN/TELEGRAM_CHAT_ID no definidos: aviso no enviado.")
        return 0
    send(text, token, chat)
    if args.once_per_date:
        state_path.parent.mkdir(parents=True, exist_ok=True)
        state_path.write_text(json.dumps({"sent_for_date": latest, "sent_on": today_local.isoformat()}, indent=2) + "\n", encoding="utf-8")
    print("aviso de Telegram enviado")
    return 0


if __name__ == "__main__":
    sys.exit(main())
