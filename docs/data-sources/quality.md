# Calidad de los datos (`quality`)

Cada observación de `series/` lleva `quality`. Los valores y el `raw_value` **nunca se alteran** para "arreglar" un
dato raro: se publican tal cual los entrega la fuente y, cuando corresponde, se marcan.

| `quality` | Significado |
|---|---|
| `raw` | Valor tal cual lo publica la fuente. No implica que esté libre de errores de la fuente. |
| `suspect` | Valor tal cual, pero fuera de los extremos históricos que publica la propia DMH (regla abajo). Usar con cautela; no se descarta ni se corrige. |
| `estimated` | Corrección manual documentada (`pipelines/curated/corrections.yml` → `corrections/{station_id}.json`). `raw_value` conserva el texto original de la fuente. |

## Regla `suspect` (S4)

Para cada estación, la DMH publica en `indexconvencional.php` un **mínimo y un máximo históricos** (con fecha). Se
guardan en `pipelines/config/stations.yml` como `dmh_extremes: {min, max, …, as_of}` (el `as_of` es el día en que se
leyó la tabla).

> Una observación con `fecha <= as_of` y valor `< min` o `> max` se marca `suspect`. Las observaciones posteriores a
> `as_of` no se evalúan (un valor nuevo puede ser un récord legítimo) y las `estimated` no se tocan.

La regla es determinista e idempotente (`pipelines/pronostica_pipelines/quality.py`, `apply_suspect_rule`): se reaplica en cada
ingesta de `dmh` y de `anuarios`, y una observación que vuelve a caer dentro de los extremos regresa a `raw`.
Los extremos se actualizan regenerando `stations.yml` (`pipelines/scripts/build_stations_yml.py`).

Resultado actual (2026-12-20): ver el reporte de la ingesta; p. ej. Encarnación, 2024-12-10, `0.00` m frente a un mínimo
histórico DMH de 3,10 m.

## Anomalías de la fuente observadas (publicadas `raw`, sin alterar)

- **Salto del Guairá, 2026-12-09 = 21,37 m**: en `vermas_convencional.php` de Salto del Guairá figura 21,37 m ese día
  (frente a ~6,2 m los días vecinos) y ese mismo valor es el "máximo histórico" que la DMH muestra para la estación.
  21,37 m es **exactamente** el valor de Ciudad del Este ese día (`2000086248`, 2026-12-09): parece un valor de otra
  estación. La regla `suspect` no lo captura porque coincide con el máximo que publica la DMH; se deja `raw`.
- **Puerto Tigre**: máximo histórico 7,91 m el 27-11-2026, fuera de la ventana de 15 días que ingerimos.
- **Ciudad del Este**: último dato 17-12-2026 (≥ 3 días de atraso ⇒ frescura `stale`). **Villa Florida**: último dato
  28-02-2025 (`stale`).
- Máximos históricos con fecha de hoy (Concepción, Rosario, Ita Enramada…): son récords del día según la DMH.
