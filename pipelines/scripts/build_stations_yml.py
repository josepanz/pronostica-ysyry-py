"""Regenera config/stations.yml (S4): 31 estaciones convencionales DMH.

- Nombre, río, código y extremos históricos: `indexconvencional.php` (1 request; o `--index-html` local).
- Coordenadas: SOLO las Tablas 2.1/2.2 de los anuarios 2021–2024 (PDFs en data/raw/anuarios/, ya
  descargados por `ingest anuarios`). Estación sin coordenadas en la fuente => `location: null`.
- Conserva de la versión anterior los datos de Asunción cargados a mano (departamento, municipio, nota).

Uso: python pipelines/scripts/build_stations_yml.py [--index-html ruta]
"""

from __future__ import annotations

import argparse
import sys
from datetime import date
from pathlib import Path

import yaml

from pronostica_pipelines.adapters import anuarios, dmh
from pronostica_pipelines.paths import CONFIG_DIR, Paths

RIVERS = {"RIO PARAGUAY": "Paraguay", "RIO PARANA": "Paraná", "RIO PILCOMAYO": "Pilcomayo",
          "RIO TEBICUARY": "Tebicuary", "RIO NEGRO": "Negro"}  # fmt: skip
YEARS_WITH_COORDS = (2021, 2022, 2023, 2024)
AS_OF = date.today().isoformat()


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--index-html")
    ap.add_argument("--as-of", default=AS_OF)
    args = ap.parse_args()
    html = Path(args.index_html).read_text("utf-8") if args.index_html else dmh.fetch_index()
    rows = dmh.parse_index(html)
    previous = {
        c["source_station_code"]: c
        for c in yaml.safe_load((CONFIG_DIR / "stations.yml").read_text("utf-8"))["stations"]
    }
    # coordenadas por año, y deben coincidir entre años
    by_year = {
        y: {
            anuarios.norm_name(s.name): s
            for s in anuarios.read_station_table(Paths().raw / "anuarios" / f"{y}.pdf")
        }
        for y in YEARS_WITH_COORDS
    }
    stations = []
    for r in rows:
        key = anuarios.norm_name(r.name)
        seen = {y: t[key] for y, t in by_year.items() if key in t}
        old = previous.get(r.code, {})
        entry: dict = {
            "source_id": "dmh",
            "source_station_code": r.code,
            "name": r.name,
            "river": RIVERS.get(r.river, r.river.title()),
            "url": dmh.URL_TEMPLATE.format(code=r.code),
        }
        if seen:
            entry["anuario_name"] = next(iter(seen.values())).name
            coords = {(s.lat, s.lon) for s in seen.values()}
            if len(coords) != 1:
                print(
                    f"AVISO {r.name}: coordenadas distintas entre anuarios {sorted(coords)}", file=sys.stderr
                )
            latest_year = max(seen)
            s = seen[latest_year]
            codes = sorted({x.omm for x in seen.values()})
            dms = lambda t: t.replace("◦", "°").replace("’", "'")  # noqa: E731
            note = (
                f"Coordenadas publicadas por la DMH en el Anuario Hidrológico {latest_year} (Tablas 2.1/2.2, "
                f"estación {s.name}, OMM {s.omm[-5:]}, en operación desde {s.started}): {dms(s.lat_dms)} {dms(s.lon_dms)}, "  # noqa: E501
                f"convertidas a grados decimales; idénticas en los anuarios {min(seen)}–{latest_year}"
                f"{'' if len(coords) == 1 else ' (¡NO idénticas!)'}. El anuario 2025 no repite las coordenadas. "  # noqa: E501
                "No se publica el datum horizontal ni el cero de escala."
            )
            if '"3' in s.lat_dms:
                note += " El anuario imprime un «3» espurio tras los segundos de la latitud; se ignoró."
            if len({c[-5:] for c in codes}) > 1:
                note += f" El código OMM de la estación cambia entre anuarios ({', '.join(codes)})."
            elif len(codes) > 1:
                note += f" El anuario cambia el formato del código ({', '.join(codes)})."
            entry["location"] = {"lat": s.lat, "lon": s.lon, "precision": "source", "note": note}
            if r.code == "2000086218":  # nota cargada a mano y verificada antes de S4
                entry["location"]["note"] = old["location"]["note"]
            entry["department"] = old.get("department") or s.department
        else:
            entry["location"] = None
            entry["department"] = old.get("department")
        entry["municipality"] = old.get("municipality")
        entry["gauge_zero_elevation"] = None
        entry["vertical_datum"] = None
        if r.min_value is not None and r.max_value is not None:
            entry["dmh_extremes"] = {
                "min": r.min_value, "min_date": r.min_date.isoformat(),
                "max": r.max_value, "max_date": r.max_date.isoformat(), "as_of": args.as_of,
            }  # fmt: skip
        stations.append(entry)
    header = (
        "# Estaciones convencionales DMH (31). GENERADO por pipelines/scripts/build_stations_yml.py:\n"
        "# nombre/río/código/extremos desde indexconvencional.php; coordenadas SOLO de los anuarios DMH\n"
        "# (sin coordenadas en fuente oficial => location: null). `dmh_extremes` = mínimo/máximo históricos que\n"  # noqa: E501
        "# publica la DMH al `as_of` (base de la regla `suspect`, docs/data-sources/quality.md).\n"
        "# `anuario_name` = nombre en las Tablas del anuario (habilita `ingest anuarios` para esa estación).\n"  # noqa: E501
    )
    out = CONFIG_DIR / "stations.yml"
    out.write_text(
        header + yaml.safe_dump({"stations": stations}, allow_unicode=True, sort_keys=False, width=110),
        "utf-8",
    )
    print(f"{len(stations)} estaciones; con ubicación: {sum(1 for s in stations if s['location'])}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
