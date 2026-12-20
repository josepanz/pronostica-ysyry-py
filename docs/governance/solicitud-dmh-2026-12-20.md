# Solicitud de acceso a la información pública — Dirección de Meteorología e Hidrología (DMH)

> **Instrucciones de uso (borrar antes de enviar):** presentar por el Portal Unificado de Acceso a
> la Información Pública (https://informacionpublica.paraguay.gov.py), eligiendo como institución
> a la DINAC / Dirección de Meteorología e Hidrología. Completar los campos entre corchetes. El
> portal pide los datos del solicitante por separado: no hace falta repetirlos en el texto si el
> formulario ya los tiene.

---

**Asunción, [fecha]**

**A la Dirección de Meteorología e Hidrología (DMH)**
**Dirección Nacional de Aeronáutica Civil (DINAC)**

**Ref.: Solicitud de información pública — Ley N.º 5282/2014 — Series hidrométricas históricas**

De mi mayor consideración:

Me dirijo a ustedes, en el marco de la Ley N.º 5282/2014 "De libre acceso ciudadano a la
información pública y transparencia gubernamental", para solicitar información hidrométrica que
la DMH produce y custodia. La información se utilizará en **Pronostica Ysyry PY**
(https://github.com/josepanz/pronostica-ysyry-py), una iniciativa ciudadana, independiente, gratuita y de
código abierto que publica datos del agua del Paraguay citando siempre a la fuente oficial.
Pronostica Ysyry PY no emite alertas y remite a la DMH y a la SEN ante cualquier emergencia.

## 1. Información solicitada

1. **Serie diaria del nivel del río Paraguay en la estación Asunción** (código DMH 2000086218,
   OMM 86218), desde el **1 de enero de 1904 hasta el 31 de diciembre de 2020**, en formato
   digital abierto (CSV o TXT). Según la ficha del indicador del SIAP-INE, estos datos están en
   la base MCH de la DMH en esos formatos.
2. **Series diarias completas** (desde el inicio de operación hasta 2020) de las estaciones
   convencionales que figuran en las Tablas 2.1 y 2.2 de los Anuarios Hidrológicos 2021–2024, en
   el mismo formato.
3. **Metadatos de cada estación:**
   - cota del cero de la escala hidrométrica y datum vertical de referencia;
   - cambios de ubicación, de instrumento o de referencia a lo largo del tiempo;
   - significado de las marcas de calidad, si existen.
4. **Coordenadas geográficas** de las estaciones convencionales publicadas en
   https://www.meteorologia.gov.py/nivel-rio/indexconvencional.php que no figuran en los anuarios
   (entre otras, Puerto Ladario, Puerto Murtinho, Cáceres, Puerto Antequera, Ita Enramada, Humaitá,
   Puerto Tigre, Cerrito, Paso de Patria, Panchito López, Coratei, San Cosme y Damián, Pozo Hondo,
   Villa Florida y Estación Arirai).
5. **Condiciones de reutilización** de los datos hidrométricos de la DMH: si se autoriza su
   redistribución con atribución (por ejemplo, bajo la licencia CC BY 4.0) y cuál es el texto de
   atribución que la DMH prefiere.
6. **Metodología de los umbrales por percentiles** (P85, P90, P95, P99) que la DMH usa en sus
   Informes de Crecidas: período de referencia y criterio de cálculo.

Solicito que la información se entregue en formato digital.

## 2. Posibles errores detectados (aporte de buena fe)

Al procesar los datos publicados, detectamos las siguientes inconsistencias. Las compartimos para
colaborar con la calidad de la información oficial. No las corregimos en nuestras publicaciones,
salvo el punto (b), donde aplicamos una corrección documentada y visible:

a. **Salto del Guairá, 09-12-2026:** la tabla de niveles muestra **21,37 m**, frente a valores
   cercanos a 6,2 m los días anterior y posterior. El valor coincide con el de Ciudad del Este ese
   mismo día y figura también como "máximo histórico" de Salto del Guairá. Podría tratarse de un
   valor asignado a la estación equivocada.
b. **Anuario Hidrológico 2023, Asunción, 03-01-2023:** figura **0,25 m**. El máximo de enero que
   informa el mismo anuario es 0,16 m, y la ANNP publica −0,25 m como mínimo anual de 2023. El
   valor correcto sería **−0,25 m** (signo omitido).
c. **Anuarios en los que los valores diarios no coinciden con el promedio, máximo o mínimo mensual
   que informa el propio anuario:** Isla Margarita 2025; Bahía Negra 2025; Alberdi 2025; Pilar 2024
   y 2025; Salto del Guairá 2024; Ciudad del Este 2023 y 2025; Ayolas 2025; Ita Corá 2025;
   Encarnación 2025. Por ejemplo, en Ciudad del Este 2025 el máximo de enero informado es 14,3 m,
   pero un día de ese mes registra 15,1 m. El detalle está disponible en el repositorio del
   proyecto.
d. **Encarnación, 10-12-2024:** figura **0,00 m**, por debajo del mínimo histórico de la estación
   (3,10 m) que informa la propia DMH.
e. **Para conocimiento del INE/SIAP** (no corresponde a la DMH): el enlace del indicador 43 al
   Anuario Hidrológico 2021 (`/wp-content/uploads/2022/04/ANUARIO-HIDROLOGICO-2021-1.pdf`) devuelve
   error 404, y su planilla de máximos mensuales registra 0,83 m para agosto de 2022, frente a
   1,10 m del Anuario Hidrológico 2022.

## 3. Consulta adicional

El formulario de consulta por rango de fechas ("Ver Otras Fechas") de la página de niveles del
río figura deshabilitado en el código de la página. Consulto si está prevista su rehabilitación.

Agradezco desde ya la atención y quedo a disposición para cualquier aclaración.

Atentamente,

[Nombre y apellido]
[C.I. N.º — si el portal no lo pide por separado]
[Correo electrónico de contacto]
