# Sentinel-1 en Copernicus Data Space: superficie de agua (S35)

**Idioma / Language:** [Español](sentinel-hub.md) · [English](sentinel-hub.en.md)

> Experimental, no oficial, solo de referencia, puede fallar. Nada de esta fuente entra hoy al pronóstico publicado.

**Qué es.** Superficie de agua **estimada** por radar (umbral VV < −17 dB) en Limpio, Villeta, Concepción, Alberdi y Pilar, en intervalos de 12 días.

**Cómo se obtiene.** Statistical API de Sentinel Hub con un cliente OAuth gratuito (`CDSE_CLIENT_ID`, `CDSE_CLIENT_SECRET`): solo devuelve estadísticas, no imágenes. Resolución 40 m. La primera corrida pide 2 años; las siguientes, 48 días. Publicado en `external/water.json` con las unidades de procesamiento estimadas de cada corrida (`processing_units_last_run`). Comando: `python -m pronostica_pipelines external run --only cdse-sentinel1`.

**Límites.** Umbral fijo sin calibrar; no ve agua bajo vegetación ni entre casas; confunde superficies lisas. Es control de extensión, no alerta. El mapa del sitio no cambia.

**Resultado (2026-12-28).** Superficie de agua contra el nivel DMH del mismo intervalo: Villeta r = 0,75 (n = 31), Concepción 0,68 (n = 22), Limpio 0,44 (n = 31); Alberdi y Pilar sin suficientes lecturas en común. La primera corrida (2 años, 5 zonas) se estimó en ~122 unidades de procesamiento; la cuota gratuita es de miles por mes, así que las corridas diarias (48 días) caben de sobra. La estimación es propia: el consumo real se mira en el panel de Copernicus Data Space.
