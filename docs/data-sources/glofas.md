# GloFAS v4 vía Open-Meteo Flood API (S14)

Caudal diario **modelado** (m³/s) del río Paraguay: reanálisis desde 1997, archivo operativo desde 2023-06 y pronóstico de ensamble de 50 miembros a 210 días. Sirve para completar lo que la DMH no publica (su página solo muestra 15 días) y para la perspectiva estacional (S16). **No es una medición.**

## Acceso, licencia y condiciones (verificado 2026-12-20)

- API pública sin clave: `https://flood-api.open-meteo.com/v1/flood` (documentación: <https://open-meteo.com/en/docs/flood-api>).
- Parámetros usados: `daily=river_discharge`, `models=consolidated_v4` (reanálisis) / `forecast_v4` (archivo operativo y pronóstico), `start_date`/`end_date`, `ensemble=true`, `past_days`, `forecast_days=210` (máximo).
- Licencia de los datos: **CC BY 4.0** (<https://open-meteo.com/en/terms>). Atribución usada: «Datos GloFAS v4 (Copernicus Emergency Management Service, JRC/ECMWF) servidos por Open-Meteo.com (CC BY 4.0) — https://open-meteo.com/ — Uso no comercial».
- La API gratuita es **solo para uso no comercial** (menos de 10 000 llamadas/día, 5 000/hora, 600/minuto). El proyecto hace ~30 llamadas por corrida diaria (3 por punto, 1,5 s de pausa). Si el sitio pasara a tener publicidad o suscripciones habría que pasar a un plan de pago.
- La API pondera el límite por cantidad de puntos por pedido (con pedidos de 49 puntos se obtuvo HTTP 429 al repetirlos sin pausa): el pipeline pide de a un punto.

## Qué se publica

| Archivo | Contenido |
|---|---|
| `glofas/{punto}.json` (`glofas-series`) | `reanalysis` (consolidated_v4, 1997-01-01 a 2025-05-31), `operational` (forecast_v4 desde 2023-06-01 hasta hoy), celda usada (`grid`), caudal medio, limitaciones |
| `glofas/{punto}.forecast.json` (`glofas-forecast`) | ensamble de 50 miembros: control, media, p10, p25, p50, p75, p90, mín y máx por día (≈ 200 días) |
| `glofas-fit/{station_id}.json` (`glofas-fit`) | relación caudal ↔ nivel DMH en el solapamiento (ver abajo) |

Todo lleva `kind: "modelado"` (o `"evaluacion"`). La reanálisis consolidada termina ~1,5 años antes de hoy; lo posterior viene del archivo operativo, **que es otra corrida** (en el solapamiento 2023-06..2025-05 las dos coinciden con r = 0,99 en Asunción y medias de 1880 y 1893 m³/s). La documentación de Open-Meteo dice «desde 1984»; en los puntos usados `consolidated_v4` arranca en **1997-01-01** (1984–1996 vienen vacíos).

Ingesta: `python -m pronostica_pipelines ingest glofas` (diaria en el cron; reanálisis incremental), `--backfill` rebaja la reanálisis completa (manual), `--point <id>` un solo punto.

## Elección de las coordenadas (la celda puede caer en otro cauce)

La API ajusta cada pedido a su propia grilla de ~5 km (la celda devuelta puede quedar hasta ~0,05° del punto pedido): el archivo publicado trae `grid` (la celda realmente usada), que es la que vale. Para cada estación se pidió una ventana de celdas alrededor (±0,10° a ±0,20°), se calculó el caudal medio de cada una (reanálisis 2022-06..2025-05), se descartaron las de caudal < 90 % del máximo de la ventana (afluentes chicos u otro cauce) y se tomó la más cercana a la estación.

| Punto | Estación (coordenada fuente) | Celda usada (`grid`) | Distancia | Caudal medio 1997–2025-05 | Caudal más reciente |
|---|---|---|---|---|---|
| Ladário (aguas arriba) | ANA 66825000 (−19,0017, −57,5942) | −19,025, −57,625 | 4,1 km | 2360 m³/s | 406 m³/s |
| Bahía Negra | DMH (−20,2298, −58,1676) | −20,275, −58,175 | 5,1 km | 3066 m³/s | 880 m³/s |
| Fuerte Olimpo | DMH (−21,0434, −57,8696) | −21,025, −57,925 | 6,1 km | 3152 m³/s | 963 m³/s |
| Vallemí | DMH (−22,1582, −57,9589) | −22,175, −58,025 | 7,1 km | 3352 m³/s | 2041 m³/s |
| Concepción | DMH (−23,4075, −57,4546) | −23,425, −57,525 | 7,4 km | 3567 m³/s | 3191 m³/s |
| **Rosario** | DMH (−24,4485, −57,146) | −24,275, −57,275 | **23,3 km** | 4681 m³/s | 6621 m³/s |
| Asunción | DMH (−25,2760, −57,6406) | −25,275, −57,675 | 3,5 km | 4995 m³/s | 9182 m³/s |
| Villeta | DMH (−25,5057, −57,5755) | −25,525, −57,625 | 5,4 km | 5058 m³/s | 9660 m³/s |
| Alberdi | DMH (−26,1830, −58,1383) | −26,225, −58,175 | 5,9 km | 5263 m³/s | 9375 m³/s |
| Pilar | DMH (−26,8691, −58,3289) | −26,825, −58,375 | 6,7 km | 5879 m³/s | 10 092 m³/s |

Controles de cordura:

- **Magnitud**: el caudal medio crece de aguas arriba hacia aguas abajo sin inversiones (Ladário 2360 → Pilar 5879 m³/s), y el valor de hoy en Asunción (~9200 m³/s) es el del río grande, no el de un afluente. El pedido que la guía de la tarea ejemplifica, (−25,28, −57,65), cae en la misma celda que se usa para Asunción.
- **Rosario**: GloFAS no tiene celda de río cerca de la coordenada DMH (las celdas vecinas rinden < 4 m³/s); se usa la celda de río más cercana, 23 km al norte, que representa el río aguas arriba del punto, no la estación. Tomalo con cuidado.
- La celda de Concepción (−23,425, −57,525) rinde 3567 m³/s; la celda de mayor caudal de su ventana está unos 17 km aguas abajo y rinde ~2 % más.
- No se contrastó el caudal con aforos de la ANA ni de otro organismo: los valores se toman como señal modelada (forma temporal), no como caudal absoluto de aforo.
- Isla Margarita (DMH) no tiene punto propio: la ventana que se evaluó para esa estación dio la misma magnitud de caudal que Fuerte Olimpo, pero no se publica aparte.

## Relación caudal GloFAS ↔ nivel DMH (evaluación, no pronóstico)

`python -m pronostica_pipelines evaluate glofas-fit` calcula, para cada punto con estación DMH, en el solapamiento (2021-01-01..hoy, 893–1841 días): correlación de Pearson y Spearman, el rezago de mayor Spearman (−5 a 60 días), un ajuste isotónico creciente nivel = f(caudal) y el error en metros, dentro de la muestra y con corte temporal 50/50 (entrena con la primera mitad, mide en la segunda); más el mismo cálculo por tramo (reanálisis hasta 2025-05-31 / archivo operativo desde 2025-06-01).

**Resultado honesto: el ajuste es POBRE en todas las estaciones** (r de Pearson entre 0,43 y 0,61). En Asunción (n = 1841 días, 2021-01-01..2026-12-20): r = 0,47 (Pearson), ρ = 0,52 (Spearman), mejor rezago 46 días (curva de rezago muy plana), error medio del ajuste isotónico 1,00 m dentro de la muestra (RMSE 1,25 m) y **1,09 m con corte temporal, contra 1,24 m de simplemente predecir el promedio**: casi no mejora. Por tramo: hasta 2025-05-31 (reanálisis) r = 0,58 con rezago 34 d; desde 2025-06-01 (archivo operativo, solo 229 días de agua más alta) ρ = 0,90 con rezago 45 d pero Pearson 0,71 (en un cálculo exploratorio aparte, con rezago de 10 días el Pearson de ese tramo daba ≈ 0,89). Hay más detalle por estación en `glofas-fit/*.json`. Causas probables, sin comprobar: 2021–2025 fue casi todo agua baja (en Asunción el nivel medio anual no sigue al caudal medio anual: 2025 tiene menos caudal que 2021 y más nivel), GloFAS tiene poca habilidad en ese régimen, y la relación caudal-nivel real tiene histéresis y efectos de remanso que un ajuste monótono ignora.

Consecuencia para S16: **no convertir el caudal GloFAS en metros con esta curva**. Usar el caudal como señal de tendencia/rasgo del modelo estacional y validar de nuevo con más agua alta. El ajuste recorta fuera del rango de entrenamiento (hoy el caudal de Asunción, ~9200 m³/s, supera el máximo del solapamiento: 6052 m³/s), así que no extrapola.
