# Pronostica Ysyry PY — web

**Idioma / Language:** [Español](README.md) · [English](README.en.md)

Next.js (App Router, static export) that reads the artifacts in `data/published/v1/` (contracts in `contracts/`).

```bash
npm ci
npm run dev        # copies the data and serves http://localhost:3000
npm run lint && npm run typecheck && npm test
NEXT_PUBLIC_BASE_PATH=/pronostica-ysyry-py npm run build   # generates out/ for GitHub Pages
```

Variables: `NEXT_PUBLIC_BASE_PATH` (empty locally) and `NEXT_PUBLIC_MAP_STYLE_URL` (default OpenFreeMap *liberty*).

- `scripts/copy-data.mjs` copies `data/published/v1` to `public/data/v1` (ignored by git). Without data, the web shows empty states.
- `lib/schemas.ts` validates each file with Zod; if it does not meet the contract, this is reported and it is not shown.
- `tests/fixtures/*.synthetic.json` are made-up data, for tests only.
- Deployment: `.github/workflows/pages.yml` (Pages must be set in *Settings → Pages → Source: GitHub Actions*).
