# GPM IMERG: lluvia vista por satélite (S35)

**Idioma / Language:** [Español](gpm-imerg.md) · [English](gpm-imerg.en.md)

> Experimental, no oficial, solo de referencia, puede fallar. Nada de esta fuente entra hoy al pronóstico publicado.

**Qué es.** Lluvia diaria **estimada** por satélite (versión Late v07) en tres cajas: alto Paraguay, Taquari–Miranda y Apa–Paraguay medio. Se conservan 90 días.

**Cómo se obtiene.** OPeNDAP de GES DISC con cuenta NASA Earthdata (`EARTHDATA_USERNAME`, `EARTHDATA_PASSWORD`; hay que autorizar la aplicación «NASA GESDISC DATA ARCHIVE» en el perfil). La contraseña solo se envía a `urs.earthdata.nasa.gov`. Publicado en `external/imerg.json`. Comando: `python -m pronostica_pipelines external run --only gpm-imerg`.

**No se prueba como variable**: la historia larga de lluvia ya la cubren CHIRPS (S20) y ERA5-Land. Queda como contexto.

**Estado (2026-12-28):** funciona en GitHub (90 días). La subversión actual de los archivos es V07C.
