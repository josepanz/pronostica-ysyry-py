# Cómo contribuir a Pronostica Ysyry PY

**Idioma / Language:** [Español](CONTRIBUTING.md) · [English](CONTRIBUTING.en.md)

Gracias por tu interés. Pronostica Ysyry PY es un observatorio abierto de agua e inundaciones del Paraguay, hecho por una iniciativa ciudadana independiente. Antes de empezar, leé el [README.es.md](README.es.md) y el [plan](docs/PLAN.md). La fuente de verdad del alcance es el plan.

Las contribuciones se publican bajo la licencia del código, AGPL-3.0-or-later (ver [LICENSE](LICENSE)).

## Entorno

- Python 3.12 o superior.
- Node.js 22.

Pipelines:

```bash
python -m venv pipelines/.venv
pipelines/.venv/Scripts/pip install -e "pipelines[dev]"   # Linux/macOS: pipelines/.venv/bin/pip
```

Web:

```bash
cd apps/web
npm ci
npm run dev
```

## Lint, formato y tests

Antes de abrir un PR corré, como mínimo:

```bash
# Desde la raíz del repo
python -m pytest pipelines
ruff check pipelines

# Desde apps/web
npm run lint && npm run typecheck && npm test
```

Los tests de `pipelines` no usan red. Los datos sintéticos van solo en `**/fixtures/**` y deben marcarse con `"synthetic": true` o un comentario equivalente.

## Ramas y commits

- Ramas de trabajo desde `main`, con prefijo de tipo: `feat/…`, `fix/…`, `docs/…`, `chore/…`.
- Commits con [Conventional Commits](https://www.conventionalcommits.org/es/v1.0.0/) en español, por ejemplo `feat(pipelines): agregar adaptador de la estación X` o `docs: aclarar límites del DEM`.
- Un commit = un cambio coherente. No mezclar datos publicados con cambios de código.

## Issues

- Antes de abrir uno, buscá si ya existe.
- Describí el problema, los pasos para reproducirlo, qué esperabas y qué pasó, y la fuente o la página afectada si aplica.
- Un reporte de seguridad **no** va en un issue público: seguí [SECURITY.md](SECURITY.md).

## Pull requests

- Enlazá el issue relacionado.
- Explicá qué cambia, por qué y cómo lo probaste.
- Si tocás datos publicados (`data/published/v1/`), explicá la fuente y la evidencia.
- Si el cambio altera el contrato, va primero en `contracts/` (ver abajo).
- Toda documentación nueva o modificada debe actualizarse en los dos idiomas (español e inglés).
- No commitees artefactos generados ni datos crudos (`data/raw/` está ignorado).

## Cambios de contrato

El contrato de datos en `contracts/` es el único punto de verdad para pipelines, web y la futura API.

1. Cambiá primero el schema en `contracts/` y actualizá `contracts/README.md`.
2. Un cambio compatible (agregar un campo opcional o una ruta nueva) queda en `v1`.
3. Un cambio incompatible requiere `v2/`. Nunca se edita `v1` en sitio.

## Cómo agregar una fuente

1. **Adaptador** en `pipelines/pronostica_pipelines/adapters/` con una sola solicitud por fuente y corrida, User-Agent identificable, timeout y sin reintentos agresivos.
2. **Entrada en `pipelines/config/sources.yml`** con `id`, organización, URL, `license` (si no está verificada, copiá literalmente `desconocida — pendiente de verificación`), atribución, `status`, `ingestion_method`, `last_verified_at` y `limitations`.
3. **Contrato**: si la fuente necesita un tipo de dato nuevo, primero `contracts/` (sección anterior).
4. **Tests** en `pipelines/tests/` con fixtures sintéticos o recortes mínimos, sin red.
5. **Licencia**: documentala en `DATA_LICENSES.md` y, si corresponde, en `THIRD_PARTY_NOTICES.md`.
6. Si la fuente no permite acceso automatizado, usá transcripción manual documentada (`transcription`, `evidence_sha256`, `notes`), como con la ANNP.

Ninguna fuente se publica sin licencia o condiciones de uso anotadas, aunque sea "pendiente de verificación".

## Cómo agregar un modelo de pronóstico

Hoy el pronóstico **no está disponible** y solo se publicará cuando esté validado. Para proponer un modelo:

1. **Baselines obligatorios**: el modelo se compara contra al menos un baseline simple (por ejemplo, persistencia o climatología). Si no le gana, no se publica.
2. **Validación walk-forward** (ventana temporal expandida o deslizante, sin mirar el futuro) antes de cualquier publicación. Reportá las métricas y su método.
3. **Sin invención**: no inventes métricas, umbrales ni capacidades. Si falta algo, `null` y una nota en `limitations`.
4. **Sin alertas**: un pronóstico no es una alerta. Toda pantalla con estimaciones lleva el aviso de estimación informativa.
5. El formato de salida va en `contracts/` antes de implementar el modelo.

## Cómo documentar una limitación

Las limitaciones son parte del producto. Si descubrís una:

- Agregala en `limitations` de la fuente en `sources.yml` o en la sección de Limitaciones del README.
- Si afecta un dato publicado, marcalo con `quality` según [docs/data-sources/quality.md](docs/data-sources/quality.md). Nunca alteres un valor para "arreglarlo": si hay una corrección, documentala en `corrections/` con evidencia.

## Qué no se puede subir

- Datos privados, datos personales, ni coordenadas de viviendas o de puntos particulares.
- Secretos: claves, tokens, `.env`, service role keys de Supabase.
- Datasets grandes (PDFs de anuarios, TIFs completos, volcados de base de datos). Se guardan URL, tamaño y SHA-256; el contenido queda local en `data/raw/` (ignorado por git).
- Imágenes o PDFs con derechos de terceros que no podamos redistribuir.

## Licencias y atribución

No borres ni modifiques la atribución de una fuente. Si agregás datos, verificá y documentá su licencia antes de publicarlos.
