"""`external run`: cada fuente por separado y en suave; publica `external/summary.json` para el sitio."""

from __future__ import annotations

from datetime import UTC, datetime

from ..catalog import new_run, record_run
from ..io import ContractError, iso, read_json, write_validated
from ..paths import Paths
from . import ana, era5land, evaluate, glofas_seasonal, imerg, seas5, swot, water
from .common import NOTICE, Skipped, out_dir

# (id en sources.yml, nombre visible, tipo de dato, módulo)
SOURCES = (  # las rápidas primero; GloFAS estacional al final (su cola en EWDS puede tardar más de media hora por pedido)
    ("ana-pantanal", "ANA Brasil: reglas del alto Paraguay y el Pantanal", "observado", ana),
    ("gpm-imerg", "GPM IMERG: lluvia vista por satélite", "estimado", imerg),
    ("swot", "SWOT: altura del agua desde el espacio", "observado", swot),
    ("cdse-sentinel1", "Sentinel-1: superficie de agua en zonas piloto", "estimado", water),
    ("era5-land", "ERA5-Land: suelo, escurrimiento y lluvia en la cuenca alta", "modelado", era5land),
    ("seas5", "SEAS5: lluvia prevista para los próximos meses", "modelado", seas5),
    ("glofas-seasonal", "GloFAS estacional: caudal previsto a varios meses", "modelado", glofas_seasonal),
)


def _verdict(source_id: str, tests: list[dict]) -> dict:
    mine = [t for t in tests if t["source_id"] == source_id]
    if not mine:
        return {"status": "contexto", "text": "Solo contexto: no se usa en el cálculo del pronóstico."}
    good = [t for t in mine if t["verdict"]["status"] == "mejora"]
    if good:
        text = " · ".join(f"{t['feature']}: mejora a {', '.join(map(str, t['verdict']['horizons']))} días" for t in good)
        return {"status": "candidata", "text": f"Candidata (todavía no entra al pronóstico). {text}. Con tantas pruebas, una mejora chica puede ser casualidad."}
    if all(t["verdict"]["status"] == "sin_datos" for t in mine):
        return {"status": "sin_datos", "text": "Sin años suficientes para probarla."}
    return {"status": "no_mejora", "text": f"No mejora el pronóstico ({len(mine)} prueba(s)); queda como contexto."}


def _write_summary(paths: Paths, now: datetime, cards: dict[str, dict], tests: list[dict]) -> None:
    sources = [{**cards[sid], "verdict": _verdict(sid, tests)} for sid, *_ in SOURCES if sid in cards]
    write_validated(out_dir(paths) / "summary.json", "external-summary", {"generated_at": iso(now), "notice": NOTICE, "sources": sources})


def run(paths: Paths, only: list[str] | None = None, now: datetime | None = None, with_eval: bool = True) -> list[dict]:
    now = now or datetime.now(UTC)
    path = out_dir(paths) / "summary.json"
    cards = {c["id"]: c for c in (read_json(path) or {}).get("sources", [])}
    prev_tests = (read_json(out_dir(paths) / "evaluation.json") or {}).get("tests", [])
    results = []
    for source_id, title, kind, module in SOURCES:
        if only and source_id not in only:
            continue
        started = datetime.now(UTC)
        card = cards.get(source_id, {"id": source_id, "data_until": None, "latest": None, "updated_at": None})
        card.update({"title": title, "kind": kind})
        status, error, read = "success", None, 0
        try:
            res = module.ingest(paths, now)
            read = res.pop("read")
            card.update(res, updated_at=iso(now), status="ok", note=None)
        except Skipped as exc:
            status, error = "skipped", str(exc)
            card.update(status=card.get("status", "skipped"), note=str(exc))
        except ContractError:
            raise
        except Exception as exc:  # falla de fuente: queda lo anterior
            status, error = "failed", f"{type(exc).__name__}: {str(exc)[:600]}"
            note = "La última actualización falló; se muestra lo anterior, si existe."
            if "licences not accepted" in str(exc) or "licence" in str(exc).lower():
                note = "Falta aceptar la licencia del conjunto de datos en el portal de Copernicus."
            card.update(status="failed", note=note)
        print(f"external {source_id}: {status}" + (f" — {error}" if error else f" leídos={read}"))
        if status != "skipped":
            record_run(paths, new_run(source_id, source_id, started, datetime.now(UTC), status, read=read, written=read, error=error))
        cards[source_id] = card
        results.append({"id": source_id, "status": status, "error": error})
        _write_summary(paths, now, cards, prev_tests)  # si la corrida se corta por tiempo, lo ya bajado queda publicado

    tests = prev_tests
    if with_eval:
        # Primero lo rápido (sin el pasado de GloFAS): si la cola de EWDS agota el tiempo, esto ya quedó publicado.
        try:
            tests = evaluate.run(paths, now, None)["tests"]
            _write_summary(paths, now, cards, tests)
        except ContractError:
            raise
        except Exception as exc:
            print(f"external evaluación: failed — {type(exc).__name__}: {str(exc)[:600]}")
        if not only or "glofas-seasonal" in only:
            runs = None
            try:
                runs = glofas_seasonal.reforecast(paths)
            except Skipped as exc:
                print(f"external reforecast: {exc}")
            except Exception as exc:
                print(f"external reforecast: failed — {type(exc).__name__}: {str(exc)[:600]}")
                if "incompleto" in str(exc) and "glofas-seasonal" in cards:  # el sitio muestra el avance
                    cards["glofas-seasonal"]["note"] = f"Prueba con años pasados en curso: {str(exc).split(': ', 1)[-1]}."
                    _write_summary(paths, now, cards, tests)
            if runs:
                try:
                    tests = evaluate.run(paths, now, runs)["tests"]
                except ContractError:
                    raise
                except Exception as exc:
                    print(f"external evaluación GloFAS: failed — {type(exc).__name__}: {str(exc)[:600]}")
    _write_summary(paths, now, cards, tests)
    return results
