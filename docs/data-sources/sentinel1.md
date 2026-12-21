# Fuente: Sentinel-1 RTC (Microsoft Planetary Computer) — agua observada por radar

| Campo | Valor |
|---|---|
| Producto | Sentinel-1 IW GRD con corrección radiométrica de terreno (RTC, γ⁰), colección STAC `sentinel-1-rtc` |
| Servicio | Microsoft Planetary Computer, STAC `https://planetarycomputer.microsoft.com/api/stac/v1` (consulta anónima; las URL de los COG se firman con `planetary-computer`, sin cuenta) |
| Procesamiento RTC | Catalyst, a partir del GRD de ESA (documentado en la descripción de la colección) |
| Cobertura sobre el área piloto | 2015-05-14 → hoy; 704 escenas en 2015–2026 (verificado 2026-12-20): 2015: 7, 2016: 46, 2017: 89, 2018: 87, 2019: 82, 2020: 90, 2021: 87, 2022: 14, 2023: 29, 2024: 26, 2025: 58, 2026: 89 — **el archivo tiene huecos** (sobre todo 2022–2024) |
| Órbitas | descendente; 385 escenas de la órbita relativa 141 (solo cubre una franja del área piloto) y 316 de la 68 (cubre toda el área, a veces partida en dos «rebanadas» que se mosaican); 3 de la 134 |
| Hora de paso | ~09:10–09:20 UTC (≈ 06 h local) |
| Licencia declarada | `CC-BY-4.0` (campo `license` de la colección en el STAC, leído 2026-12-20) |
| Términos | https://planetarycomputer.microsoft.com/terms (página que se renderiza con JavaScript: **no se pudo leer automáticamente**; revisar a mano) |
| Atribución | «Contains modified Copernicus Sentinel data [año] processed by ESA; Sentinel-1 RTC by Catalyst, distributed by Microsoft Planetary Computer.» |
| Acceso a los datos | Lectura por ventana (HTTP range) de `vv` (COG de ~1,8 GB por escena); se baja solo el recorte del área piloto, promediado a la grilla del DEM (≈30 m) |

La descripción de la colección dice que «se requiere una cuenta de Planetary Computer para obtener tokens SAS» en algunos
usos; la firma anónima que usa este proyecto funcionó en las pruebas (2026-12-20), con límites de tasa propios del servicio.
Si el servicio exigiera cuenta, el paso de CI falla en suave (ver `.github/workflows/ingest.yml`) y la web sigue sirviendo lo ya publicado.

## Por qué RTC y no GRD
La colección `sentinel-1-grd` (σ⁰ sin corrección de terreno) sería el plan B. RTC se eligió porque ya trae γ⁰
calibrado y corregido por relieve (comparable entre órbitas) y marca las zonas no iluminadas por el radar como
sin dato. No se necesitó el plan B.

## Referencia de validación: JRC Global Surface Water (`jrc-gsw`)
- Colección `jrc-gsw` de Planetary Computer (occurrence v1.4, 1984–2021). El STAC declara la licencia como
  `proprietary`; el JRC ofrece estos datos de acceso libre pidiendo citar a Pekel, J.-F., Cottam, A., Gorelick, N. &
  Belward, A. S. (2016), *High-resolution mapping of global surface water and its long-term changes*, Nature 540,
  418–422, https://doi.org/10.1038/nature20584. No se verificó la página de política de datos del JRC en esta corrida.
- Solo se usa para (1) definir el **cauce/agua permanente** (ocurrencia ≥ 50 %) y (2) validar. Lo único que se publica
  es la máscara binaria derivada `sar/permanent-water-gran-asuncion-limpio.tif` (~13 KB), no el raster del JRC.

## Qué se publica
`data/published/v1/sar/` — ver [contracts/README.md](../../contracts/README.md) y [la metodología](../methodology/sar-water.md).

## Comando
`python -m pronostica_pipelines ingest sentinel1 [--since AAAA-MM-DD] [--max-new N] [--workers N]`. Incremental: busca las
pasadas de los últimos 30 días anteriores a la última procesada (el archivo RTC llega con retraso) y procesa solo las que
no están en `flooded-area.json`. Sin estado previo arranca en 2026-10-01 (ventana del evento); el archivo histórico
(`--since 2015-01-01`) se corre a mano (≈ 1 h con 5 lecturas en paralelo). Una pasada que falla se omite y se reintenta
en la corrida siguiente; la corrida queda registrada en `ingestion/runs.json`.
