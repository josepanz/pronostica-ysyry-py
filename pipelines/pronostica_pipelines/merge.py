"""Merge acumulativo de la serie (ADR-011): upsert por fecha, revisiones, huecos, nunca borrar."""

from __future__ import annotations

import csv
import io
from dataclasses import dataclass
from datetime import date, datetime, timedelta

from .adapters.dmh import Reading
from .io import iso


@dataclass
class MergeStats:
    added: int = 0
    revised: int = 0

    @property
    def written(self) -> int:
        return self.added + self.revised


def compute_gaps(dates: list[str]) -> list[dict]:
    """Rangos de días faltantes entre la primera y la última fecha."""
    ds = sorted(date.fromisoformat(d) for d in dates)
    gaps = []
    for a, b in zip(ds, ds[1:], strict=False):
        if (b - a).days > 1:
            gaps.append(
                {"from": (a + timedelta(days=1)).isoformat(), "to": (b - timedelta(days=1)).isoformat()}
            )
    return gaps


def empty_series(station_id: str) -> dict:
    return {
        "station_id": station_id,
        "unit": "m",
        "time_resolution": "P1D",
        "timezone_original": "America/Asuncion",
        "observations": [],
        "gaps": [],
        "revisions": [],
    }


def merge_series(
    existing: dict | None,
    station_id: str,
    readings: list[Reading],
    source_dataset: str,
    now: datetime,
    prevail: bool = False,
) -> tuple[dict, MergeStats]:
    """`prevail=True`: la fuente nueva (anuario validado) manda; si la fecha venía de otra fuente se
    reasigna `source_dataset` (con revisión solo si el valor cambia)."""
    series = existing if existing is not None else empty_series(station_id)
    by_date = {o["date"]: o for o in series["observations"]}
    stats = MergeStats()
    for r in readings:
        key = r.date.isoformat()
        current = by_date.get(key)
        if current is None:
            by_date[key] = {
                "date": key,
                "value": r.value,
                "quality": r.quality,
                "source_dataset": source_dataset,
                "raw_value": r.raw_value,
                "first_seen_at": iso(now),
            }
            stats.added += 1
        elif current["value"] != r.value:
            series["revisions"].append(
                {
                    "date": key,
                    "previous_value": current["value"],
                    "new_value": r.value,
                    "detected_at": iso(now),
                }
            )
            current["value"] = r.value
            current["raw_value"] = r.raw_value
            if prevail or r.quality == "estimated":
                current["quality"] = r.quality
            if prevail:
                current["source_dataset"] = source_dataset
            stats.revised += 1
        elif prevail and (
            current["source_dataset"] != source_dataset
            or (current["quality"] == "estimated") != (r.quality == "estimated")
        ):
            # raw/suspect son equivalentes acá (suspect lo reasigna quality.apply_suspect_rule)
            current["source_dataset"] = source_dataset
            current["raw_value"] = r.raw_value
            if (current["quality"] == "estimated") != (r.quality == "estimated"):
                current["quality"] = r.quality
            stats.revised += 1
    series["observations"] = [by_date[k] for k in sorted(by_date)]
    series["gaps"] = compute_gaps(list(by_date))
    return series, stats


def to_csv(series: dict) -> str:
    buf = io.StringIO(newline="")
    w = csv.writer(buf, lineterminator="\n")
    w.writerow(["date", "value", "unit", "quality", "source_dataset"])
    for o in series["observations"]:
        w.writerow([o["date"], o["value"], series["unit"], o["quality"], o["source_dataset"]])
    return buf.getvalue()
