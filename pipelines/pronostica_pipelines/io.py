"""Escritura determinista de artefactos, siempre validados contra `contracts/`."""

from __future__ import annotations

import json
import re
from functools import cache
from pathlib import Path
from typing import Any

from jsonschema import Draft202012Validator, FormatChecker

from .paths import CONTRACTS_DIR


class ContractError(Exception):
    """El artefacto no cumple su JSON Schema."""


@cache
def _validator(schema_name: str) -> Draft202012Validator:
    schema = json.loads((CONTRACTS_DIR / f"{schema_name}.schema.json").read_text("utf-8"))
    Draft202012Validator.check_schema(schema)
    return Draft202012Validator(schema, format_checker=FormatChecker())


def validate(schema_name: str, data: Any) -> None:
    errors = sorted(_validator(schema_name).iter_errors(data), key=lambda e: list(e.path))
    if errors:
        detail = "; ".join(f"/{'/'.join(map(str, e.path))}: {e.message}" for e in errors[:5])
        raise ContractError(f"{schema_name}: {detail}")


def dumps(data: Any) -> str:
    return json.dumps(data, indent=2, ensure_ascii=False) + "\n"


_SCALAR = r'(?:"(?:[^"\\]|\\.)*"|-?\d[\d.eE+-]*|null|true|false)'
_FLAT_ARRAY = re.compile(r"\[\s*" + _SCALAR + r"(?:\s*,\s*" + _SCALAR + r")*\s*\]")


def dumps_compact(data: Any) -> str:
    """Como `dumps`, pero cada arreglo de escalares (una fila de serie) queda en una sola línea."""
    return _FLAT_ARRAY.sub(lambda m: re.sub(r"\s*\n\s*", "", m.group(0)), dumps(data))


def write_text_if_changed(path: Path, text: str) -> bool:
    path.parent.mkdir(parents=True, exist_ok=True)
    if path.exists() and path.read_text("utf-8") == text:
        return False
    path.write_bytes(text.encode("utf-8"))
    return True


def write_validated(path: Path, schema_name: str, data: Any, compact: bool = False) -> bool:
    """Valida y escribe JSON. Devuelve True si el archivo cambió. `compact`: filas de series en una línea."""
    validate(schema_name, data)
    return write_text_if_changed(path, dumps_compact(data) if compact else dumps(data))


def read_json(path: Path) -> Any | None:
    if not path.exists():
        return None
    return json.loads(path.read_text("utf-8"))


def iso(dt) -> str:
    return dt.strftime("%Y-%m-%dT%H:%M:%SZ")
