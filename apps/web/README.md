# Pronostica Ysyry PY — web

**Idioma / Language:** [Español](README.md) · [English](README.en.md)

Next.js (App Router, export estático) que lee los artefactos de `data/published/v1/` (contratos en `contracts/`).

```bash
npm ci
npm run dev        # copia los datos y levanta http://localhost:3000
npm run lint && npm run typecheck && npm test
NEXT_PUBLIC_BASE_PATH=/pronostica-ysyry-py npm run build   # genera out/ para GitHub Pages
```

Variables: `NEXT_PUBLIC_BASE_PATH` (vacío en local) y `NEXT_PUBLIC_MAP_STYLE_URL` (por defecto OpenFreeMap *liberty*).

- `scripts/copy-data.mjs` copia `data/published/v1` a `public/data/v1` (ignorado por git). Sin datos, la web muestra estados vacíos.
- `lib/schemas.ts` valida con Zod cada archivo; si no cumple el contrato, se informa y no se muestra.
- `tests/fixtures/*.synthetic.json` son datos inventados, solo para tests.
- Despliegue: `.github/workflows/pages.yml` (Pages debe estar en *Settings → Pages → Source: GitHub Actions*).
