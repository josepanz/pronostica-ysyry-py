# Security policy

**Idioma / Language:** [Español](SECURITY.md) · [English](SECURITY.en.md)

## How to report a vulnerability

Use GitHub's private vulnerability reporting: in the repository, **Security → Report a vulnerability** (Private Vulnerability Reporting). This way the report is visible only to the maintainer until a fix is published.

Do not open a public issue for a vulnerability.

## What not to publish in issues or PRs

- Exploitable details of an unfixed vulnerability.
- Keys, tokens, passwords, `.env` or any secret.
- Personal data or coordinates of homes or private points.
- Database dumps or private datasets.

## Supported versions

Only the `main` branch receives security fixes. Pronostica Ysyry PY is at version 0.1, in development; there are no releases with extended support.

## Scope

It includes the code in `pipelines/`, `apps/web/`, the workflows in `.github/` and the deployment configuration. It does not include third-party services (DMH, ANNP, Copernicus, OpenStreetMap, OpenFreeMap, Nominatim), which must be reported to their owners.

## Secrets and keys

- The Supabase **anon key** is public by design: it is meant to be used in the client, and its security depends on the access policies (RLS). Its appearing in the code or in the browser is not a vulnerability by itself.
- The Supabase **service role key** never goes into the repository, the web code or the logs. If it leaks, rotate it immediately from the Supabase dashboard and report it through the private channel.
- CI secrets are loaded in *Settings → Secrets and variables → Actions* and are not committed.
