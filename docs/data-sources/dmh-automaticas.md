# DMH — estaciones automáticas de nivel del río (S19)

**Estado: `planned (sin datos)`.** Verificado de nuevo el **2026-12-21**; no se implementó adaptador ni ingesta porque la fuente no
publica lo necesario (código de estación, coordenadas ni serie). No se adivinó nada a partir de los nombres.

## Qué se consultó (1 pedido por página, `User-Agent: PronosticaYsyryPY/0.1 (+https://github.com/josepanz/pronostica-ysyry-py)`, pausa de ≥ 3 s)

| URL | Resultado |
|---|---|
| `https://www.meteorologia.gov.py/nivel-rio/indexautomatica.php` | HTTP 200, HTML de ~123 kB. Una tabla por río con **11 filas** en 5 grupos (Río Paraguay 6, Río Tebicuary 2, Lago Ypacaraí 1, Río Yukyrymi 1, Río Yhaguy 1). Columnas: `ESTACIÓN`, `FECHA`, `NIVEL DEL DÍA`, `VARIACIÓN DIARIA`. |
| `…/wp-content/themes/dmh/assets/plugins/productos/nivel-rio-automaticas.js?ver=1.1` | HTTP 200, 461 bytes: solo configura DataTables (sin pedidos de datos). |
| `https://www.meteorologia.gov.py/ysyry/` | HTTP 200. Es el gráfico del pronóstico de Asunción (ya cubierto por el adaptador DMH); no tiene estaciones automáticas. |
| `https://www.meteorologia.gov.py/emas/` (301 desde `http://`) | HTTP 200. Son **estaciones meteorológicas automáticas** (temperatura, humedad, presión, lluvia, viento, UV, radiación), **no nivel de río**. Trae metadatos (código, código OMM, latitud, longitud) y declara un feed abierto `https://www.meteorologia.gov.py/emas/data.json` (actualizado cada 3 min). **No se descargó**: queda fuera del alcance de esta tarea (nivel); ver «Pista» abajo. |

## Qué hay y qué falta (`indexautomatica.php`)

- **Hay** (fecha 2026-12-21): nombre de la estación, fecha del último dato, nivel del día (m) y variación diaria (cm). Ejemplos: «Río Jejuí - Liberación - Dpto. San Pedro» 0,97 m (21-12-2026), «Alberdi» 9,12 m (21-12-2026), «Pilar» 6,53 m (10-12-2026).
- **Falta**:
  - **Código de estación**: no hay en la tabla, ni en atributos `data-*`, ni en scripts. Las filas no tienen enlaces (no existe un equivalente a `vermas_convencional.php?code=…`; no hay ningún `vermas_*` en la página).
  - **Coordenadas**: ninguna (ni en HTML, ni en JSON embebido, ni en JS). Solo hay un JSON-LD genérico de Yoast.
  - **Serie de nivel**: la página dice «actualizados en intervalos de 10 minutos», pero **solo muestra un valor por estación** (el último día). No hay JSON, CSV ni endpoint de datos enlazado; el único script de la página es DataTables.
  - **Estado heterogéneo** (anomalías, se documentan, no se corrigen): Naranjahai con último dato 24-10-2026 (12,27 m, +543 cm); Pilar 10-12-2026; Arroyos y Esteros–Yhaguy 20-02-2026; Aregua en mantenimiento (según la investigación del 2026-12-20).
- Alberdi aparece también en las convencionales (valores distintos el mismo día): son fuentes distintas, no se mezclan.

## Decisión

- No hay `location` ni identificador estable ⇒ **no se publican en `stations.json` ni en `/estaciones`** (un nombre libre no es un identificador y no se puede georreferenciar sin adivinar).
- Un valor diario por estación sin historial se podría acumular día a día (como las convencionales), pero sin código la clave sería el texto del nombre, que la DMH puede cambiar; no se hace sin confirmación del dueño.
- La fila `dmh-nivel-automatica` de `catalog.yml` queda `estado: parcial` con esta verificación.

## Pista para más adelante

1. Pedir a la DMH (DINAC) por correo el listado de estaciones automáticas con código, coordenadas y el acceso a las lecturas de 10 minutos.
2. El feed `emas/data.json` trae código + latitud/longitud para las **meteorológicas**: se implementó en S23 (lluvia observada por estación; otra variable): ver [dmh-emas.md](dmh-emas.md). No resuelve el nivel de las automáticas del río.
