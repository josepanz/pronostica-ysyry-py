# Pronostica Ysyry PY

**Idioma / Language:** [Español](README.md) · [English](README.en.md)

Open observatory for water and floods in Paraguay. It gathers official river-level readings, accumulates them day by day with their source, and shows them together with the terrain elevation of any point you check.

> Pronostica Ysyry PY es una iniciativa ciudadana independiente. No es un servicio oficial ni emite alertas. Ante una emergencia seguí las indicaciones de la DMH y de la SEN.
>
> *Pronostica Ysyry PY is an independent citizen initiative. It is not an official service and does not issue alerts. In an emergency, follow the instructions of the DMH and the SEN.*

- Site: https://josepanz.github.io/pronostica-ysyry-py/
- Repository: https://github.com/josepanz/pronostica-ysyry-py
- Version: 0.1 in progress (see [ROADMAP.en.md](ROADMAP.en.md))
- Language: English (this file). Spanish version (primary): [README.md](README.md)

## What it is

Pronostica Ysyry PY is a generic brand for adding water and climate modules for Paraguay over time: today water and floods (river level), and later rainfall, drought and heat. The initial pilot area is Limpio, but the product scope is national.

## Actual status (0.1 in progress)

### What works today on the site

- **Map** with point lookup by coordinates, Google Maps URL, Plus Code or address (addresses are searched in Nominatim only when you request it).
- **Point card** with elevation from the Copernicus GLO-30 digital surface model (DSM, ~30 m), computed in your browser, with its dataset, resolution and warnings.
- **31 DMH conventional stations** with automatic daily readings (a GitHub Actions workflow runs every day). Each station has a page with a chart and CSV download. 16 have a location (coordinates taken from the yearbooks); 15 have no location because the DMH does not publish one.
- **Daily series for Asunción 2021–2025** from the DMH Hydrological Yearbooks, plus daily accumulation of the current reading. Each value shows date, source and quality. A documented correction exists for 03-01-2023 (−0.25 m, quality `estimated`).
- **Annual extremes for Asunción 1980–2026**, transcribed by hand from a chart published by ANNP.
- **1983 event** (`/eventos/1983`): peak of 9.01 m on 29-05-1983 according to the DMH table, with what is documented and its limits. There is no daily series for 1983.
- **Source catalogue** with status, license and limitations for each source (see [DATA_LICENSES.en.md](DATA_LICENSES.en.md)).
- **Methodology** and **data** (downloads) pages.

### What is NOT there yet

- **Forecast: not available.** It will only be published once validated (baselines and walk-forward validation).
- **Flood simulation and flood perimeters**: do not exist.
- **Alerts or risk traffic lights**: we do not issue alerts.
- **Satellite (SAR) and scenarios**: roadmap.
- **FastAPI + PostGIS API** (S2): pending. Database and API will be documented in [docs/operations/database.en.md](docs/operations/database.en.md) once ready.
- **DMH automatic stations** (`indexautomatica.php`): outside 0.1 (no code, no coordinates, no series).
- **1983 as a daily series**: no downloadable source with a clear license.

Informational estimate, not an official alert, and it does not replace instructions from the authorities.

## Architecture (static-first)

- A GitHub Actions workflow runs the Python pipelines (daily cron) and publishes versioned JSON, CSV and GeoTIFF files to `data/published/v1/`.
- The web app is Next.js exported as a static site to GitHub Pages and reads those files; there is no server.
- `contracts/` defines the data contract (JSON Schema 2020-12) that pipelines, web and, in S2, the API validate against.
- Full decisions and rationale: [docs/architecture/decisions.en.md](docs/architecture/decisions.en.md). Plan and slices: [docs/PLAN.en.md](docs/PLAN.en.md).

## Requirements

- Python 3.12 or later
- Node.js 22

## Local installation and run

### Pipelines

```bash
python -m venv pipelines/.venv
pipelines/.venv/Scripts/pip install -e "pipelines[dev]"   # Linux/macOS: pipelines/.venv/bin/pip
```

From the repository root:

```bash
python -m pronostica_pipelines ingest dmh       # Asunción river level (1 request), cumulative merge
python -m pronostica_pipelines ingest dem       # Copernicus GLO-30 clip
python -m pronostica_pipelines ingest catalog   # sources.json, stations.json, events/*.json
python -m pronostica_pipelines ingest all
```

The yearbook ingest (`ingest anuarios`) is manual and does not run in the daily cron. A source failure is recorded as `failed` in `ingestion/runs.json` and does not delete data.

### Web

```bash
cd apps/web
npm ci
npm run dev        # copies the data and serves http://localhost:3000
```

To build the static site as on Pages:

```bash
NEXT_PUBLIC_BASE_PATH=/pronostica-ysyry-py npm run build   # generates out/
```

## Tests

```bash
python -m pytest pipelines      # pipelines, no network
ruff check pipelines

cd apps/web
npm run lint && npm run typecheck && npm test
```

## Database and API (S2)

Pending: see [docs/operations/database.en.md](docs/operations/database.en.md).

## Contributing

Read [CONTRIBUTING.en.md](CONTRIBUTING.en.md) before opening a PR. To report a security issue, follow [SECURITY.en.md](SECURITY.en.md). Code of conduct: [CODE_OF_CONDUCT.en.md](CODE_OF_CONDUCT.en.md).

All documentation is kept in Spanish and English. The exception is the [access-to-information request to the DMH](docs/governance/solicitud-dmh-2026-12-20.md), a formal letter written in Spanish only.

How does this forecast, explained simply (kids included), with a glossary and what GloFAS is? See [docs/methodology/como-pronosticamos.en.md](docs/methodology/como-pronosticamos.en.md).

## Licenses

- **Code**: GNU Affero General Public License v3.0 or later (AGPL-3.0-or-later). See [LICENSE](LICENSE).
- **Data**: each source has its own license or terms; the AGPL for the code does **not** cover the data. See [DATA_LICENSES.en.md](DATA_LICENSES.en.md). The DMH license is **desconocida — pendiente de verificación** (unknown, pending verification).
- **Dependencies**: see [THIRD_PARTY_NOTICES.en.md](THIRD_PARTY_NOTICES.en.md).
- **Citation**: see [CITATION.cff](CITATION.cff).

## Limitations

- The DMH publishes about 15 days of readings: history is built by accumulating from the first run. Gaps are shown as gaps; they are never interpolated.
- 15 of the 31 stations have no location published by the source; the other 16 use the coordinates from the DMH Hydrological Yearbooks. No gauge zero datum is published.
- Elevation is a ~30 m DSM (includes buildings and vegetation). It is not the floor level of a dwelling nor flood data.
- Proximity to a station does not imply a hydraulic relationship with the checked point.
- Some source values are anomalous and are published unchanged, flagged according to [docs/data-sources/quality.en.md](docs/data-sources/quality.en.md).
- DMH and ANNP licenses are not verified. The ANNP extremes are transcribed manually without a second reading.

Informational estimate, not an official alert, and it does not replace instructions from the authorities.

Pronostica Ysyry PY es una iniciativa ciudadana independiente. No es un servicio oficial ni emite alertas. Ante una emergencia seguí las indicaciones de la DMH y de la SEN.
