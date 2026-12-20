"""Escritura determinista de artefactos, siempre validados contra `contracts/`."""

from __future__ import annotations

import json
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


def write_text_if_changed(path: Path, text: str) -> bool:
    path.parent.mkdir(parents=True, exist_ok=True)
    if path.exists() and path.read_text("utf-8") == text:
        return False
    path.write_bytes(text.encode("utf-8"))
    return True


def write_validated(path: Path, schema_name: str, data: Any) -> bool:
    """Valida y escribe JSON. Devuelve True si el archivo cambió."""
    validate(schema_name, data)
    return write_text_if_changed(path, dumps(data))


def read_json(path: Path) -> Any | None:
    if not path.exists():
        return None
    return json.loads(path.read_text("utf-8"))


def iso(dt) -> str:
    return dt.strftime("%Y-%m-%dT%H:%M:%SZ")
