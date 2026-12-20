"""Rutas del repositorio. `Paths(root)` permite redirigir los datos en tests."""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

PACKAGE_DIR = Path(__file__).resolve().parent
PIPELINES_DIR = PACKAGE_DIR.parent
REPO_ROOT = PIPELINES_DIR.parent
CONFIG_DIR = PIPELINES_DIR / "config"
CURATED_DIR = PIPELINES_DIR / "curated"
CONTRACTS_DIR = REPO_ROOT / "contracts"


@dataclass(frozen=True)
class Paths:
    root: Path = REPO_ROOT

    @property
    def published(self) -> Path:
        return self.root / "data" / "published" / "v1"

    @property
    def raw(self) -> Path:
        return self.root / "data" / "raw"
