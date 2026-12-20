# Loader de Pronostica Ysyry PY: corre `python -m pronostica_pipelines db sync` (migraciones + upsert).
# Imagen mínima: solo validación de contratos + psycopg (sin rasterio/pdfplumber).
# Contexto de build: la raíz del repo.
FROM python:3.12-slim-bookworm AS builder
ENV PIP_NO_CACHE_DIR=1 PIP_DISABLE_PIP_VERSION_CHECK=1
RUN python -m venv /opt/venv
COPY infra/docker/loader-requirements.txt /tmp/requirements.txt
RUN /opt/venv/bin/pip install -r /tmp/requirements.txt

FROM python:3.12-slim-bookworm
ENV PATH="/opt/venv/bin:$PATH" PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
RUN useradd --system --uid 10001 --no-create-home loader
COPY --from=builder /opt/venv /opt/venv
WORKDIR /app
COPY pipelines/pronostica_pipelines ./pipelines/pronostica_pipelines
COPY contracts ./contracts
COPY db ./db
# data/published/v1 se monta como volumen de solo lectura (ver compose.yaml).
USER loader
ENV PYTHONPATH=/app/pipelines
ENTRYPOINT ["python", "-m", "pronostica_pipelines", "db", "sync"]
