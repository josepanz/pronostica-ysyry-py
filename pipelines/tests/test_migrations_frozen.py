"""Las migraciones publicadas en main son inmutables.

`db sync` rechaza una migración aplicada cuyo checksum cambió. Si agregás una migración nueva,
sumala a `db/migrations/checksums.json`. Nunca edites una existente: creá otra.
"""

import hashlib
import json
from pathlib import Path

MIGRATIONS = Path(__file__).resolve().parents[2] / "db" / "migrations"


def test_published_migrations_unchanged() -> None:
    frozen = json.loads((MIGRATIONS / "checksums.json").read_text(encoding="utf-8"))
    for name, expected in frozen.items():
        text = (MIGRATIONS / name).read_text(encoding="utf-8").replace("\r\n", "\n")
        assert hashlib.sha256(text.encode("utf-8")).hexdigest() == expected, (
            f"{name} fue modificada: las migraciones aplicadas no se editan, creá una nueva"
        )


def test_every_migration_is_frozen() -> None:
    frozen = json.loads((MIGRATIONS / "checksums.json").read_text(encoding="utf-8"))
    files = {p.name for p in MIGRATIONS.glob("[0-9][0-9][0-9][0-9]_*.sql")}
    assert files == set(frozen), f"Agregá a checksums.json: {sorted(files - set(frozen))}"
