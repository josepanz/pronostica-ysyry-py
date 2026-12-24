# Niveles aguas arriba y vecinos: ANA Brasil e INA Argentina (S14)

**Idioma / Language:** [Español](upstream-gauges.md) · [English](upstream-gauges.en.md)

Estaciones de nivel con **acceso público, programático y verificado** (2026-12-20). Los niveles son **observados**, pero cada estación tiene su cero de escala **local**: no se comparan en valor absoluto con la DMH. Se publican en `upstream/{id}.json` (contrato `upstream-series`) con índice en `upstream/index.json`.

| Estación | Fuente | Desde | Último dato | Observaciones |
|---|---|---|---|---|
| Ladário (Base Naval), río Paraguai, código 66825000 | ANA | 1900-01 | 2026-12-19 | 46 251 días |
| Porto Murtinho, río Paraguai, 67100000 | ANA | 1939-01 | 2026-12-20 | 31 515 días |
| Puerto Pilcomayo (Clorinda), río Paraguay, estación 55 | INA | 1910-01-02 | 2026-12-20 | 39 809 días |
| Puerto Formosa, río Paraguay, estación 57 | INA | 2006-01-01 | 2026-12-20 | 7 554 días |

## ANA Brasil — funciona, con una duda de licencia

- Servicio web público `https://telemetriaws1.ana.gov.br/ServiceANA.asmx` (llamadas GET, respuesta XML `DataTable`), sin clave ni login:
  - `HidroSerieHistorica?codEstacao=…&dataInicio=dd/mm/aaaa&dataFim=…&tipoDados=1&nivelConsistencia=` → una fila por mes y nivel de consistencia con `Cota01..Cota31` (cm). La fila de consistencia 2 (consistida) gana a la 1 (bruta). Para Ladário: consistido hasta 2023-12 y bruto hasta 2026-07.
  - `DadosHidrometeorologicos?codEstacao=…&dataInicio=…&dataFim=…` → telemetría cada 15 min (cm), sin consistir. Se promedia por día completo (≥ 48 de 96 lecturas) para lo posterior al último dato histórico (calidad `t`). La respuesta no declara zona horaria.
  - `ListaEstacoesTelemetricas` → listado con coordenadas (de ahí salen las de las estaciones).
- Comprobación cruzada: la DMH republica Ladário y Porto Murtinho; el último nivel de la telemetría de Ladário (1,51–1,53 m) coincide con el de la DMH (1,54 m) del mismo día.
- **Licencia**: la página de datos abiertos de la ANA dice «Todo o conteúdo deste site está publicado sob a licença Creative Commons Atribuição-SemDerivações 3.0 Não Adaptada» (<https://www.gov.br/ana/pt-br/acesso-a-informacao/dados-abertos>) y ofrece sus datos para uso de la sociedad, pero no hay un texto de licencia específico para el servicio web. Se publican los valores diarios **sin modificarlos** (salvo la media diaria de telemetría) y con atribución; la cláusula «sin derivaciones» no está aclarada: **pendiente de verificación**. Si la ANA lo objeta, se retira.
- Trato respetuoso: 2 pedidos por estación y corrida diaria (el histórico completo, ~10 MB de XML, solo la primera vez; luego ~400 días).

## INA Argentina — funciona, sin licencia declarada

- API REST pública y documentada (<https://www.argentina.gob.ar/ina/recursos/aplicacionweb-datos-hidrologicos>), sin clave: `https://alerta.ina.gob.ar/a5/obs/puntual/estaciones?rio=PARAGUAY` y `https://alerta.ina.gob.ar/a5/obs/puntual/observaciones?series_id=55&timestart=…&timeend=…` (JSON con `valor` en m). `series_id` de alturas observadas = id de estación (55 Puerto Pilcomayo, 57 Puerto Formosa; red de escalas de la Prefectura Naval).
- El día es el local de Argentina (UTC−3); si hay varias lecturas el mismo día se conserva la última.
- La página no declara licencia ni términos de uso: **desconocida — pendiente de verificación**; se publica con atribución y se retira si el INA lo pide. No hay `robots.txt` (404).
- El INA publica también estaciones DMH (Bahía Negra, Olimpo, Concepción, Rosario, Asunción, Villeta, Alberdi, Pilar) y un nivel de alerta/evacuación por estación; no se ingieren (duplican a la DMH). Formosa: alerta 7,8 m y evacuación 8,3 m según el INA (escala PNA).

## Hallazgo para la perspectiva estacional (S16)

Sobre el solapamiento con Asunción DMH (2021–2025, ~1660–1830 días), correlación de Pearson con el nivel de Asunción (lag con mayor r entre 0 y 60–90 días):

| Estación | r | lag | diferencia media (Asunción − estación) |
|---|---|---|---|
| Puerto Pilcomayo (INA) | **0,996** | 0 d | −0,57 m |
| Puerto Formosa (INA) | 0,906 | 0 d | −1,31 m |
| Porto Murtinho (ANA) | 0,827 | 5 d | −1,50 m |
| Ladário (ANA) | 0,679 | 0 d | −0,37 m |

Puerto Pilcomayo (frente a Asunción) es prácticamente la misma escala y tiene registro diario desde 1910: sirve de **proxy de Asunción para años anteriores** (p. ej. 1983: su máximo diario es 9,22 m el 1983-05-30, no verificado contra la DMH ni la ANNP, cuyo máximo es 9,01 m; los ceros de escala difieren). Esto es un hallazgo exploratorio, no se publica como serie de Asunción.

## S29: río Paraná y Pilcomayo (verificado 2026-12-23)

| Fuente | Estado | Detalle |
|---|---|---|
| DMH convencional (`indexconvencional.php`) | **funciona** | Ya se ingería: 11 estaciones del Paraná (Salto del Guairá, Ciudad del Este, Encarnación, Ayolas, Itá Corá, Itá Pirú con anuarios 2021–2025; Cerrito, Paso de Patria, Panchito López, Coratei, San Cosme y Damián, Puerto Tigre solo desde dic-2026) y Pozo Hondo (Pilcomayo). No publica niveles de alerta. |
| INA `alerta.ina.gob.ar/a5`, río Paraná | **funciona** | Escalas PNA diarias: Puerto Iguazú (9), Posadas (14), Ituzaingó (15), Itá Ibaté (16), Itatí (17), Paso de la Patria (18), Corrientes (19), ingeridas desde 1995 con sus `nivel_alerta`/`nivel_evacuacion`. |
| INA, caudal de Yacyretá (series 936 afluente, 937 efluente) | funciona, no ingerido | m³/s diarios; el contrato de estaciones es de nivel. |
| INA, Pilcomayo (La Paz, Puesto Jerez, Puerto Pilcomayo; fuente SSRH) | **sin dato actual** | El 2026-12-23 la última lectura era del 2026-10-01: no sirve como nivel «de hoy». |
| INA, Puerto Maní | sin dato | Última lectura 2024. |
| ANA Brasil, Paraná alto (64617000, 64620000, 64625000) | no | La telemetría respondió sin lecturas. |
| EBY (eby.gov.py) | no | Sin datos numéricos accesibles por máquina en la sección «nivel del embalse». |
| GloFAS (Open-Meteo Flood) | no usado aquí | Caudal modelado que no representa las represas; con mediciones disponibles no hace falta. |

Licencia del INA: no declarada (igual que en S14); se publica con atribución y se retira si lo piden.

## S31: ceros de escala para el mapa del Paraná

El INA publica `cero_ign` en la ficha de Itá Ibaté (52,42), Itatí (45,66) y Corrientes (42,39) (`/a5/obs/puntual/estaciones/{id}`);
no en Posadas, Ituzaingó ni Paso de la Patria. El de Ituzaingó (57,41) sale de la res. 095/2018 del ICAA Corrientes. Para Formosa,
Puerto Pilcomayo y las escalas DMH no se encontró cero oficial sin cuenta. No publicado = no se usa (o se estima y se dice).
