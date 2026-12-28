# Pronostica Ysyry PY

**Idioma / Language:** [Español](README.md) · [English](README.en.md)

Observatorio abierto de agua e inundaciones del Paraguay. Reúne lecturas oficiales de nivel de río, las acumula día a día con su fuente y las muestra junto con la elevación del terreno de cualquier punto consultado.

> Pronostica Ysyry PY es una iniciativa ciudadana independiente. No es un servicio oficial ni emite alertas. Ante una emergencia seguí las indicaciones de la DMH y de la SEN.

- Sitio: https://josepanz.github.io/pronostica-ysyry-py/
- Repositorio: https://github.com/josepanz/pronostica-ysyry-py
- Versión: 0.1 en curso (ver [ROADMAP.md](ROADMAP.md))
- Idioma: español (este archivo). Versión en inglés: [README.en.md](README.en.md)

## Qué es

Pronostica Ysyry PY es una marca genérica para ir sumando módulos de información hídrica y climática del país: hoy agua e inundaciones (nivel de río), y a futuro lluvia, sequía y calor. El área piloto inicial es Limpio, pero el alcance del producto es nacional.

## Estado real (0.1 en curso)

### Qué funciona hoy en el sitio

- **Mapa** con consulta de un punto por coordenadas, URL de Google Maps, Plus Code o dirección (la dirección se busca en Nominatim solo cuando la pedís).
- **Ficha del punto** con elevación del modelo digital de superficie (DSM) Copernicus GLO-30 (~30 m), calculada en tu navegador, con su dataset, resolución y advertencias.
- **31 estaciones convencionales de la DMH** con lectura diaria automática (un workflow de GitHub Actions corre todos los días). Hay una página por estación con gráfico y descarga en CSV. 16 tienen ubicación (coordenadas tomadas de los anuarios); 15 quedan sin ubicación porque la DMH no las publica.
- **Serie diaria de Asunción 2021–2025** desde los Anuarios Hidrológicos de la DMH, más la acumulación diaria de la lectura actual. Cada dato muestra fecha, fuente y calidad. Hay una corrección documentada del 03-01-2023 (−0,25 m, calidad `estimated`).
- **Extremos anuales de Asunción 1980–2026** transcritos a mano desde un gráfico publicado por la ANNP.
- **Evento 1983** (`/eventos/1983`): pico de 9,01 m el 29-05-1983 según la tabla de la DMH, con lo documentado y sus límites. No hay serie diaria de 1983.
- **Catálogo de fuentes** con estado, licencia y limitaciones de cada una (ver [DATA_LICENSES.md](DATA_LICENSES.md)).
- **Metodología** y **datos** (descargas) en el sitio.

### Qué NO hay todavía

- **Pronóstico: no disponible.** Se publicará solo cuando esté validado (baselines y validación walk-forward).
- **Simulación de inundaciones y perímetros** de inundación: no existen.
- **Alertas ni semáforo de riesgo**: no emitimos alertas.
- **Satélite (SAR) y escenarios**: roadmap.
- **API FastAPI + PostGIS** (S2): pendiente. La base de datos y la API se documentan en [docs/operations/database.md](docs/operations/database.md) cuando estén listas.
- **Automáticas de la DMH** (`indexautomatica.php`): fuera de 0.1 (sin código, sin coordenadas y sin serie).
- **1983 como serie diaria**: no hay fuente descargable con licencia clara.

Estimación informativa, no constituye una alerta oficial ni sustituye indicaciones de las autoridades.

## Arquitectura (static-first)

- Un workflow de GitHub Actions ejecuta los pipelines Python (cron diario) y publica JSON, CSV y GeoTIFF versionados en `data/published/v1/`.
- La web es Next.js exportado como sitio estático a GitHub Pages y lee esos archivos; no hay servidor.
- `contracts/` define el contrato de datos (JSON Schema 2020-12) que validan pipelines, web y, en S2, la API.
- Decisiones completas y su motivo: [docs/architecture/decisions.md](docs/architecture/decisions.md). Plan y slices: [docs/PLAN.md](docs/PLAN.md).

## Requisitos

- Python 3.12 o superior
- Node.js 22

## Instalación y ejecución local

### Pipelines

```bash
python -m venv pipelines/.venv
pipelines/.venv/Scripts/pip install -e "pipelines[dev]"   # Linux/macOS: pipelines/.venv/bin/pip
```

Desde la raíz del repo:

```bash
python -m pronostica_pipelines ingest dmh       # nivel del río Asunción (1 solicitud), merge acumulativo
python -m pronostica_pipelines ingest dem       # recorte Copernicus GLO-30
python -m pronostica_pipelines ingest catalog   # sources.json, stations.json, events/*.json
python -m pronostica_pipelines ingest all
```

El ingreso de anuarios (`ingest anuarios`) es manual y no corre en el cron diario. Una falla de la fuente se registra como `failed` en `ingestion/runs.json` y no borra datos.

### Web

```bash
cd apps/web
npm ci
npm run dev        # copia los datos y levanta http://localhost:3000
```

Para generar el sitio estático como en Pages:

```bash
NEXT_PUBLIC_BASE_PATH=/pronostica-ysyry-py npm run build   # genera out/
```

## Tests

```bash
python -m pytest pipelines      # pipelines, sin red
ruff check pipelines

cd apps/web
npm run lint && npm run typecheck && npm test
```

## Base de datos y API (S2)

Pendiente: ver [docs/operations/database.md](docs/operations/database.md).

## Cómo contribuir

Leé [CONTRIBUTING.md](CONTRIBUTING.md) antes de abrir un PR. Para reportar un problema de seguridad, seguí [SECURITY.md](SECURITY.md). Las normas de convivencia están en [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).


¿Cómo pronostica esto, explicado fácil (también para niños), con glosario y qué es GloFAS? Ver [docs/methodology/como-pronosticamos.md](docs/methodology/como-pronosticamos.md).
Toda la documentación se mantiene en español e inglés. La excepción es la [solicitud de acceso a la información a la DMH](docs/governance/solicitud-dmh-2026-12-20.md), una carta formal escrita solo en español.

## Licencias

- **Código**: GNU Affero General Public License v3.0 o posterior (AGPL-3.0-or-later). Ver [LICENSE](LICENSE).
- **Datos**: cada fuente tiene su propia licencia o condiciones; la AGPL del código **no** cubre los datos. Ver [DATA_LICENSES.md](DATA_LICENSES.md). La licencia de la DMH está **desconocida — pendiente de verificación**.
- **Dependencias**: ver [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
- **Cita**: ver [CITATION.cff](CITATION.cff).

## Limitaciones

- La DMH publica unos 15 días de lectura: el histórico se construye acumulando desde la primera corrida. Los huecos se muestran como huecos; nunca se interpolan.
- 15 de las 31 estaciones no tienen ubicación publicada por la fuente; las 16 restantes usan las coordenadas de los Anuarios DMH. No hay cota del cero de escala (datum) publicada.
- La elevación es un DSM de ~30 m (incluye edificios y vegetación). No es la cota del piso de una vivienda ni un dato de inundación.
- La cercanía a una estación no implica relación hidráulica con el punto consultado.
- Algunos valores de la fuente son anómalos y se publican sin alterar, marcados según [docs/data-sources/quality.md](docs/data-sources/quality.md).
- Las licencias de la DMH y de la ANNP no están verificadas. La transcripción de los extremos ANNP es manual y sin segunda lectura.

Estimación informativa, no constituye una alerta oficial ni sustituye indicaciones de las autoridades.

Pronostica Ysyry PY es una iniciativa ciudadana independiente. No es un servicio oficial ni emite alertas. Ante una emergencia seguí las indicaciones de la DMH y de la SEN.
