# Decisiones de arquitectura (ADR resumidos)

Las ADR-001..008 de la especificación original siguen vigentes salvo lo que se reemplaza acá.

- **ADR-001 (reemplazada)** — GitHub es el repositorio primario y público; GitLab puede ser espejo.
- **ADR-009 — Static-first.** Producción gratuita: GitHub Actions ejecuta pipelines (cron) y publica
  artefactos JSON/CSV/COG versionados en `data/published/v1`; Next.js se exporta estático a GitHub
  Pages. La API FastAPI + PostGIS (ADR-002/003) es el camino self-hosted y consume los mismos
  artefactos. Motivo: costo cero, sin servidor que mantener, disponible desde el día 1.
- **ADR-010 — Contrato único de datos** en `contracts/` (JSON Schema). Web, pipelines y API se
  validan contra él. Cambios incompatibles ⇒ `v2`.
- **ADR-011 — Serie DMH acumulativa.** DMH expone 15 días; el pipeline hace *upsert* idempotente por
  fecha, conserva revisiones y nunca borra. Huecos se publican como `gaps`, no se interpolan.
- **ADR-012 — DEM en el navegador.** Recorte Copernicus GLO-30 (COG) por bbox configurable,
  publicado como archivo estático y muestreado con geotiff.js. Sin servidor de tiles en 0.1.
- **ADR-013 — Nombre Pronostica PY** (2026-12-20): marca genérica para sumar módulos (agua, lluvia, sequía, calor). Se descartó "Ysyry" porque la DMH tiene un "Proyecto Ysyry" oficial (meteorologia.gov.py/ysyry). Mitigaciones del nombre: aviso permanente de iniciativa ciudadana no oficial y ningún pronóstico publicado sin validación.
- **ADR-014 — Librerías**: gráficos Apache ECharts; mapa MapLibre GL JS + OpenFreeMap (configurable);
  Plus Codes con `open-location-code`; Python: httpx, selectolax o BeautifulSoup, rasterio, pydantic.
