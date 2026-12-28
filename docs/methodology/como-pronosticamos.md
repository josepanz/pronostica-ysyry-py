# Cómo pronosticamos el río (explicado fácil)

[English](como-pronosticamos.en.md)

> **Experimental, no oficial, solo de referencia, puede fallar.** Para avisos oficiales: DMH (meteorologia.gov.py) y SEN.

Este documento tiene tres niveles. Leé el que te sirva:

1. **Para niños (y para cualquiera):** la idea con ejemplos de la vida diaria.
2. **Palabras técnicas:** cada término con su explicación clara.
3. **Para quien quiere el detalle:** cuántos modelos, de qué clase, cómo se eligen, y qué es GloFAS.

El detalle técnico completo está en [forecasting.md](forecasting.md) (corto plazo) y [seasonal-outlook.md](seasonal-outlook.md) (meses).

---

## 1. Para niños

### ¿Qué hacemos?

Tratamos de adivinar **hasta dónde va a llegar el agua del río** en los próximos días y meses. Pero no adivinamos al azar: miramos lo que el río hizo antes.

### El río es como una bañera grande

Imaginá una bañera. Si ayer el agua subió un poquito, y hoy subió otro poquito, lo más probable es que mañana siga subiendo un poquito. El río Paraguay es enorme y lento: **cambia despacio**, por eso lo que hizo ayer dice mucho de lo que hará mañana.

### El agua viene de arriba

El río Paraguay nace en Brasil y baja hacia nosotros. El agua que hoy está en **Ladário** o **Porto Murtinho** (ciudades río arriba, en Brasil) tarda varios días o semanas en llegar a Asunción. Es como ver venir a un amigo por la calle: si lo ves en la esquina, sabés que en un ratito toca el timbre. Por eso miramos esas ciudades de arriba.

### Probamos a varios "adivinos" y nos quedamos con el mejor

Tenemos varios "adivinos" (programas) que usan reglas distintas:

- Uno dice siempre: **"mañana igual que hoy"**. Es el más simple. Lo usamos como vara para medir a los demás.
- Otro mira **si viene subiendo o bajando** y sigue esa dirección.
- Otro hace **un promedio** de los últimos días.
- Otros hacen **cuentas más complicadas** con muchos días del pasado y con las ciudades de arriba.

¿Cómo sabemos cuál es el mejor? **Les tomamos examen con años viejos.** Les escondemos lo que pasó, por ejemplo en 2019, les pedimos que lo adivinen, y después comparamos con lo que pasó de verdad. El que menos se equivoca gana. Si ninguno le gana al de "mañana igual que hoy", usamos ese.

### No damos un número exacto, damos un rango

En vez de decir "va a estar en 7 metros", decimos **"probablemente entre 6,5 y 7,5 metros"**. Es como el pronóstico del tiempo cuando dice "entre 25 y 30 grados". Y revisamos con los años viejos si ese rango acertó 8 de cada 10 veces. Si acertó menos, lo avisamos con un cartel: **"Menos confiable"**.

### ¿Por qué puede fallar?

Porque una lluvia enorme que nadie esperaba puede cambiar todo, porque los aparatos que miden el río a veces fallan, y porque el futuro nunca es igual al pasado. Por eso decimos siempre que **puede fallar** y que lo oficial es la DMH.

---

## 2. Palabras técnicas, explicadas

| Término | Qué quiere decir |
|---|---|
| **Pronóstico (forecasting)** | Estimar un valor futuro (el nivel del río) usando datos del pasado. |
| **Nivel del río** | Altura del agua medida en una regla fija (el "cero" de la estación). En Asunción puede ser negativo: −0,25 m en 2023 quiere decir que el agua quedó 25 cm por debajo de ese cero. |
| **Serie de tiempo** | Una lista de mediciones ordenadas por fecha: el nivel de cada día. |
| **Rezago (lag)** | El valor de hace N días. "Rezago 7" = el nivel de hace una semana. |
| **Autorregresivo (AR)** | Un modelo que pronostica una variable usando **sus propios valores pasados**. "Auto" = de sí mismo. |
| **Recursivo** | Pronosticar mañana, usar ese pronóstico como si fuera dato para pronosticar pasado mañana, y así en cadena. |
| **Directo** | Lo contrario: un modelo distinto para cada horizonte (uno para 30 días, otro para 60…), sin encadenar. Acumula menos error en plazos largos. |
| **Horizonte** | Cuántos días hacia adelante se pronostica (1 día, 7 días, 90 días…). |
| **Variable externa (exógena)** | Un dato que no es el propio río pero ayuda a pronosticarlo: el nivel río arriba, el caudal de GloFAS, la lluvia. |
| **Tiempo de viaje** | Cuánto tarda el agua en ir de una estación a otra. Por eso usamos el nivel de arriba *de hace varios días*. |
| **Persistencia** | El modelo "mañana igual que hoy". Es la referencia mínima: si un modelo no le gana, no sirve. |
| **Climatología** | Lo que el río hace "normalmente" en esa época del año, promediando muchos años. |
| **Análogos** | Buscar en la historia los años que empezaron parecidos a este y ver qué pasó después. |
| **Regresión Ridge** | Una regresión lineal (una fórmula del tipo nivel = a·x + b·y + …) con un freno que evita que los números se vuelvan locos cuando hay pocos datos. |
| **HistGradientBoosting** | Muchos árboles de decisión pequeños ("si el río subió más de X, entonces…") que se suman y se corrigen entre sí. |
| **Backtest / validación con años pasados** | Tomarle examen al modelo con datos que no vio, simulando que estamos en una fecha vieja. |
| **Rolling origin (origen móvil)** | El backtest se repite avanzando en el tiempo: entrenar hasta enero y probar febrero, entrenar hasta febrero y probar marzo… Así nunca se usa el futuro para adivinar el pasado. |
| **MAE** | Error absoluto medio: en promedio, cuántos centímetros se equivocó. |
| **MASE** | El MAE dividido por el error de la persistencia. Menor que 1 = le gana a "mañana igual que hoy". |
| **Pinball loss** | Una forma de medir qué tan bueno es un *rango*, no solo un número. |
| **Intervalo conformal / CQR** | Una técnica para armar el rango usando los errores reales del pasado, para que acierte la proporción prometida (8 de cada 10). |
| **Cobertura** | Qué proporción de veces el valor real quedó dentro del rango. Prometemos 80 %. |
| **Reanálisis** | Reconstrucción del pasado con un modelo físico alimentado con observaciones. Es "lo que el modelo cree que pasó". |
| **Ensamble** | Correr el mismo modelo muchas veces con condiciones apenas distintas para ver el abanico de futuros posibles. |
| **MAPE (no lo usamos)** | Error en porcentaje. No sirve cuando el valor puede ser cero o negativo, como en Asunción. |

---

## 3. Para quien quiere el detalle

### En una frase

**Pronóstico probabilístico del nivel del río basado en datos, con selección de modelos por validación histórica.** Sí es forecasting. Combina modelos **autorregresivos** (el pasado del propio río) con **variables externas** (estaciones río arriba y caudal modelado GloFAS).

### Corto plazo: 1 a 14 días

Código: [`pipelines/pronostica_pipelines/forecast/models.py`](../../pipelines/pronostica_pipelines/forecast/models.py).

- **6 familias de modelos candidatos:**
  1. `Persistence`: mañana igual que hoy (referencia).
  2. `TrendPersistence`: sigue la tendencia reciente.
  3. `MovingAverage`: promedio de los últimos días.
  4. `RidgeLags`: regresión Ridge sobre rezagos.
  5. `AutoRegressive`: AR(p) por mínimos cuadrados con intercepto, ajustado a 1 paso y aplicado **de forma recursiva**.
  6. `HistGB`: HistGradientBoosting (árboles) sobre rezagos.
- **Rezagos usados:** 1, 2, 3, 7, 14, 21 y 28 días.
- **Cuántos modelos:** cada familia se prueba con varias configuraciones (cantidad de rezagos, fuerza del freno, profundidad de los árboles), para cada horizonte. Son decenas de modelos ajustados por estación; se publica solo el ganador de cada horizonte.
- **Cómo se elige:** backtest con origen móvil mensual y 2025 como año de prueba. Gana el de menor MASE por horizonte.
- **Rango:** intervalo conformal a partir de los errores del backtest.
- **Resultado en Asunción:** error medio de 2, 7 y 17 cm a 1, 3 y 7 días, contra 4, 12 y 26 cm de la persistencia.

### Perspectiva de meses: hasta 110 días

Código: [`pipelines/pronostica_pipelines/outlook/models.py`](../../pipelines/pronostica_pipelines/outlook/models.py).

- **3 referencias:** `persist` (persistencia), `clim` (climatología), `clim_change` (cambio típico de la época).
- **4 candidatos:**
  - `analog`: los 20 años históricos más parecidos.
  - `ridge_loc`: Ridge con el propio río (nivel actual y cambios de 7, 30 y 90 días).
  - `ridge_up`: Ridge con el propio río **más Ladário y Porto Murtinho** río arriba.
  - `ridge_glofas`: Ridge con el propio río **más el caudal GloFAS** de hoy (desde 1997).
- **Enfoque directo:** un modelo por estación y por horizonte, que predice **cuánto va a cambiar** el nivel.
- **Backtest:** bloques de 5 años desde 1945. Se elige el modelo con 2010–2017 y se confirma con 2018–2026; tiene que ganar al menos 2 % para reemplazar a la referencia.
- **Rango:** CQR. **Regla de cobertura:** si el rango no acierta al menos 7 de cada 10 veces a 7 días, la estación no se publica. Los horizontes intermedios que fallan se muestran como "Menos confiable".

### ¿Por qué no LSTM ni redes neuronales?

Tenemos una serie diaria por estación: poca información para una red. Los modelos simples ya son muy fuertes en un río lento, y en las pruebas con años pasados ganan los lineales y los de árboles. Además sus rangos son más fáciles de calibrar. Una LSTM podría sumarse como un candidato más, pero **solo se publicaría si le gana a la referencia** en el mismo examen.

### Reentrenamiento

Todos los modelos se vuelven a entrenar y a evaluar automáticamente cada día con GitHub Actions. Nada se ajusta a mano.

---

## 4. GloFAS: qué es, para qué sirve y cómo lo usamos

### Qué es

**GloFAS** (Global Flood Awareness System, "Sistema Global de Alerta de Inundaciones") es un sistema del programa europeo **Copernicus**, operado por el **JRC** y el **ECMWF** (el centro europeo de pronóstico del tiempo). Simula **cuánta agua corre por cada río del mundo** (el *caudal*, en m³/s), en celdas de unos 5 km.

### Cómo funciona

1. Toma la lluvia, la nieve y la temperatura (observadas y pronosticadas por el ECMWF).
2. Un **modelo hidrológico** calcula cuánta de esa agua se infiltra, cuánta se evapora y cuánta escurre hacia los ríos.
3. Un **modelo de ruteo** hace viajar esa agua por la red de ríos, celda por celda, hasta el mar.
4. Lo corre **muchas veces con condiciones apenas distintas** (ensamble) para dar un abanico de futuros de hasta unos 30 días.
5. También tiene un **reanálisis**: el mismo modelo corrido hacia atrás, para reconstruir el caudal del pasado (en nuestros puntos, desde 1997).

Ojo: GloFAS **no mide** el río. Es un modelo físico, y por eso todo lo que viene de GloFAS se rotula **"modelado"**, nunca "observado".

### Cómo lo obtenemos

Lo descargamos gratis, sin cuenta, desde la API de **Open-Meteo** (licencia CC BY 4.0, uso no comercial). Código: [`pipelines/pronostica_pipelines/glofas.py`](../../pipelines/pronostica_pipelines/glofas.py). Fuente y limitaciones: [docs/data-sources/glofas.md](../data-sources/glofas.md).

### Cómo lo usamos como variable externa

- **En la perspectiva de meses (`ridge_glofas`):** el modelo recibe el nivel del propio río **más el logaritmo del caudal GloFAS de hoy** en Asunción. Así aprende cosas como "si GloFAS dice que viene mucho caudal, el nivel tiende a subir en los próximos meses".
- **Solo se usa donde gana el examen.** `ridge_glofas` compite contra los demás en el backtest. Hoy en Asunción es el modelo elegido para 7, 14 y 21 días; en otras estaciones y horizontes gana otro y no se usa.
- **En el sitio:** el pronóstico de ensamble de GloFAS se muestra aparte, rotulado como modelado, para comparar con lo observado.

### Lo que hay que saber (honestamente)

Comparado directamente con el nivel de la DMH, **GloFAS solo acierta poco**: en Asunción la correlación es de 0,47, y convertir el caudal en nivel tiene un error de alrededor de 1 m. Por eso **nunca lo usamos solo**: es una pista más dentro de un modelo que también mira al propio río, y solo se queda si demuestra que mejora el pronóstico.

---

## Variables externas: de dónde vienen y si ayudan (S35)

**Para niños:** además de mirar la bañera, preguntamos a otros: a las reglas que están muy arriba, a satélites y a computadoras de Europa. Pero antes de hacerles caso les tomamos examen con años viejos. Si no ayudan a adivinar mejor, los escuchamos como noticia y **no los usamos para adivinar**.

| Dato | De dónde sale | Cuenta | ¿Para qué? | ¿Entra al pronóstico? |
|---|---|---|---|---|
| Ladário y Porto Murtinho | ANA Brasil | no | agua que viene bajando | sí, cuando gana el examen (`ridge_up`) |
| GloFAS de hoy | Copernicus vía Open-Meteo | no | caudal estimado | sí, cuando gana el examen (`ridge_glofas`) |
| 9 reglas del Pantanal | ANA Brasil | no | ver más arriba | no todavía; solo Miranda mejoró un poquito a 30 días |
| Altura SWOT | satélite NASA/CNES | no | controlar el río desde el espacio | no; es un control |
| Agua por radar (Sentinel-1) | Copernicus Data Space | gratis | cuánta superficie se moja | no; es un control |
| GloFAS de meses, ERA5-Land, SEAS5 | Copernicus | gratis | suelo mojado, lluvia y caudal futuros | no; todavía sin datos (falta aceptar licencias) |
| Lluvia IMERG | NASA | gratis | cuánto llovió | no; contexto |

Cada fuente tiene su página en [docs/data-sources](../data-sources/) y los números están en `data/published/v1/external/evaluation.json`. La regla: una variable nueva solo es candidata si mejora al menos 2 % en 2010–2017 **y** no empeora desde 2018. Como se prueban muchas, una mejora chica puede ser pura suerte.

---

## 5. Lo que tomamos del primer prototipo (LSTM de COVID)

El punto de partida del proyecto fue un cuaderno con modelos LSTM autorregresivos para el número reproductivo de COVID, con ventanas de 7 a 42 días y "factores externos". De ahí tomamos y corregimos:

| Idea original | Cómo quedó |
|---|---|
| Ventanas de N días | Rezagos de 1 a 28 días, comparando tamaños |
| Modelo autorregresivo | AR(p) recursivo y otros modelos con rezagos |
| Validación avanzando en el tiempo | Backtest con origen móvil y bloques de años |
| Estacionalidad | Climatología, análogos, día del año |
| Factores externos | Variables reales en columnas propias (río arriba, GloFAS) |
| MAPE | MAE, MASE, pinball y cobertura (el nivel puede ser negativo) |
| Un solo número | Rangos con probabilidad y aviso de "menos confiable" |

Y agregamos lo que faltaba: comparar siempre contra una referencia simple, entrenar con muchos ejemplos (no con una sola ventana) y evaluar con datos que el modelo nunca vio.
