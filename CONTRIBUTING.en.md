# How to contribute to Pronostica Ysyry PY

**Idioma / Language:** [Español](CONTRIBUTING.md) · [English](CONTRIBUTING.en.md)

Thank you for your interest. Pronostica Ysyry PY is an open observatory for water and floods in Paraguay, made by an independent citizen initiative. Before you start, read the [README.en.md](README.en.md) and the [plan](docs/PLAN.en.md). The source of truth for the scope is the plan.

Contributions are published under the code license, AGPL-3.0-or-later (see [LICENSE](LICENSE)).

## Environment

- Python 3.12 or later.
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

## Lint, format and tests

Before opening a PR, run at least:

```bash
# From the repo root
python -m pytest pipelines
ruff check pipelines

# From apps/web
npm run lint && npm run typecheck && npm test
```

The `pipelines` tests do not use the network. Synthetic data goes only in `**/fixtures/**` and must be marked with `"synthetic": true` or an equivalent comment.

## Branches and commits

- Work branches from `main`, with a type prefix: `feat/…`, `fix/…`, `docs/…`, `chore/…`.
- Commits follow [Conventional Commits](https://www.conventionalcommits.org/es/v1.0.0/), in Spanish, for example `feat(pipelines): agregar adaptador de la estación X` or `docs: aclarar límites del DEM`.
- One commit = one coherent change. Do not mix published data with code changes.

## Issues

- Before opening one, check whether it already exists.
- Describe the problem, the steps to reproduce it, what you expected and what happened, and the affected source or page if applicable.
- A security report does **not** go in a public issue: follow [SECURITY.en.md](SECURITY.en.md).

## Pull requests

- Link the related issue.
- Explain what changes, why, and how you tested it.
- If you touch published data (`data/published/v1/`), explain the source and the evidence.
- If the change alters the contract, it goes first in `contracts/` (see below).
- All new or changed documentation must be updated in both languages (Spanish and English).
- Do not commit generated artifacts or raw data (`data/raw/` is ignored).

## Contract changes

The data contract in `contracts/` is the single source of truth for pipelines, web and the future API.

1. Change the schema in `contracts/` first and update `contracts/README.md`.
2. A compatible change (adding an optional field or a new path) stays in `v1`.
3. An incompatible change requires `v2/`. `v1` is never edited in place.

## How to add a source

1. **Adapter** in `pipelines/pronostica_pipelines/adapters/` with a single request per source and run, an identifiable User-Agent, a timeout and no aggressive retries.
2. **Entry in `pipelines/config/sources.yml`** with `id`, organization, URL, `license` (if it is not verified, copy literally `desconocida — pendiente de verificación` *(unknown — pending verification)*), attribution, `status`, `ingestion_method`, `last_verified_at` and `limitations`.
3. **Contract**: if the source needs a new data type, `contracts/` first (previous section).
4. **Tests** in `pipelines/tests/` with synthetic fixtures or minimal extracts, without network.
5. **License**: document it in `DATA_LICENSES.md` and, if applicable, in `THIRD_PARTY_NOTICES.md`.
6. If the source does not allow automated access, use documented manual transcription (`transcription`, `evidence_sha256`, `notes`), as with the ANNP.

No source is published without its license or terms of use noted, even if it is "pending verification".

## How to add a forecasting model

Today the forecast is **not available** and will only be published once it is validated. To propose a model:

1. **Mandatory baselines**: the model is compared against at least one simple baseline (for example, persistence or climatology). If it does not beat it, it is not published.
2. **Walk-forward validation** (expanding or sliding time window, without looking at the future) before any publication. Report the metrics and their method.
3. **No invention**: do not invent metrics, thresholds or capabilities. If something is missing, `null` and a note in `limitations`.
4. **No alerts**: a forecast is not an alert. Every screen with estimates carries the informational-estimate notice.
5. The output format goes in `contracts/` before implementing the model.

## How to document a limitation

Limitations are part of the product. If you discover one:

- Add it to the source's `limitations` in `sources.yml` or to the Limitations section of the README.
- If it affects published data, mark it with `quality` according to [docs/data-sources/quality.en.md](docs/data-sources/quality.en.md). Never alter a value to "fix" it: if there is a correction, document it in `corrections/` with evidence.

## What cannot be uploaded

- Private data, personal data, or coordinates of homes or private points.
- Secrets: keys, tokens, `.env`, Supabase service role keys.
- Large datasets (yearbook PDFs, full TIFs, database dumps). The URL, size and SHA-256 are stored; the content stays local in `data/raw/` (ignored by git).
- Images or PDFs with third-party rights that we cannot redistribute.

## Licenses and attribution

Do not delete or modify a source's attribution. If you add data, verify and document its license before publishing it.
