# Atajos. En Windows sin make, ejecute los comandos equivalentes (ver docs/operations/database.md).
PY ?= pipelines/.venv/bin/python
ifeq ($(OS),Windows_NT)
PY = pipelines/.venv/Scripts/python
endif

.PHONY: up down logs sync test lint
up:      ## DB + API REST (PostgREST) en segundo plano
	docker compose up -d db api
down:    ## Detiene los servicios (conserva el volumen pgdata)
	docker compose down
logs:
	docker compose logs -f --tail=100
sync:    ## Carga data/published/v1 en la base (migraciones + upsert idempotente)
	docker compose --profile sync run --rm --build loader
test:
	$(PY) -m pytest pipelines
lint:
	$(PY) -m ruff check pipelines
