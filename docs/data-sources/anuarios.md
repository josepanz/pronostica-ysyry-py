# Anuarios Hidrológicos DMH — ingesta (S3)

Comando manual: `python -m pronostica_pipelines ingest anuarios` (también `workflow_dispatch` → `anuarios` en `ingest.yml`). No corre en el cron diario. Config: `pipelines/config/anuarios.yml`.

- Descarga 1 request por PDF a `data/raw/anuarios/` (gitignoreado) con el User-Agent del proyecto. `data/raw/anuarios/report.json` guarda URL, tamaño, SHA-256, línea de coordenadas y contraste SIAP por año.
- Extracción: `pypdf` localiza la página (título "Valores/Niveles diarios … Asunción" + fila `Promedio`); `pdfplumber` da la posición x de cada palabra. `pypdf` (texto plano y `layout`) desalinea columnas cuando hay celdas vacías (días 29–31), por eso no alcanza.
- Parser: día × 12 meses; coma o punto decimal; `-` o celda en blanco = sin dato (nunca 0); etiqueta `31.0` (2022) tolerada.
- Validación por año (si falla, el año NO se publica y el run queda `partial`): días inexistentes sin valor (bisiesto 2024); promedio mensual calculado vs. PDF con tolerancia 0,02 m (el PDF redondea sobre más decimales); máximo y mínimo con tolerancia 0,01 m.
- Merge: `source_dataset = dmh-anuario-hidrologico-<año>`, `quality: raw`, `raw_value` = texto de la celda; ante valor distinto prevalece el anuario y se registra en `revisions`.
- 2023: **no publicado**. El PDF trae el 03-ene-2023 como `0,25` (probable `-0,25` sin signo): el máximo de enero declarado (0,16) no coincide con el calculado (0,25). No se corrige a mano.
- Contraste SIAP (XLSX indicador 43, máximos mensuales 2015–2023): 2021 12/12, 2023 8/8 (ene–ago) y 2022 11/12 (agosto: anuario 1,10 vs SIAP 0,83; el anuario es internamente consistente).
