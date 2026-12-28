import type { Metadata } from 'next';
import { CATEGORIES, CategoryIcon } from '@/components/Categories';
import { ExternalVariables } from '@/components/ExternalVariables';
import { Disclaimer } from '@/components/Notices';
import { serverData } from '@/lib/data/server';
import { variableRows } from '@/lib/external/rows';

export const metadata: Metadata = { title: 'Metodología' };

const ASUNCION = 'dmh-2000086218';

export default async function Metodologia() {
  const [external, outlook, fit] = await Promise.all([
    serverData.externalSummary(),
    serverData.outlook(ASUNCION),
    serverData.glofasFit(ASUNCION),
  ]);
  const rows = variableRows(external.status === 'ok' ? external.data : null, {
    modelByHorizon: outlook.status === 'ok' ? outlook.data.model_by_horizon : undefined,
    glofasPearson: fit.status === 'ok' ? fit.data.pearson_r : undefined,
  });
  return (
    <>
      <h1>Metodología</h1>
      <Disclaimer />
      <h2>Qué hay</h2>
      <ul>
        <li>Lecturas de nivel de río publicadas por fuentes oficiales, acumuladas día a día con su fecha y su fuente.</li>
        <li>Elevación (modelo digital de superficie Copernicus GLO-30, ~30 m) y pendiente aproximada, calculadas en tu navegador.</li>
        <li>Un evento histórico (1983) con lo documentado y sus límites.</li>
      </ul>
      <h2>Qué no hay</h2>
      <ul>
        <li>No hay pronósticos propios ni mapas de inundación. No dibujamos perímetros de inundación. Lo más cercano son los{' '}
          <a href="../escenarios/">escenarios hipotéticos de screening topográfico</a>: relieve conectado al río para una cota o un nivel que elegís, siempre rotulados como no oficiales (ver <code>docs/methodology/flood-simulation.md</code>).</li>
        <li>No hay semáforo de riesgo ni alertas: no sustituimos a las autoridades.</li>
        <li>La elevación es la de la superficie del terreno y lo construido (DSM), no la altura de una vivienda ni la cota del piso.</li>
        <li>La cercanía a una estación no implica relación hidráulica con el punto consultado.</li>
        <li>Los huecos en las series se muestran como huecos; nunca se interpolan.</li>
      </ul>
      <ExternalVariables rows={rows} />
      <h2>Agua observada por satélite (radar)</h2>
      <p>
        En el <a href="../mapa/">mapa</a> y en <a href="../escenarios/">escenarios</a> podés activar una capa con el agua que vio el
        radar del satélite Sentinel-1 en cada pasada (cada 6 a 12 días, desde 2015). Es <strong>observado por satélite (radar), una
        estimación automática que puede fallar</strong>: no ve bien el agua entre edificios ni bajo árboles, puede confundir superficies
        lisas con agua y no mide profundidad. Complementa los niveles del río, no los reemplaza, y no cambia la respuesta de{' '}
        <a href="../me-llega-el-agua/">¿Me llega el agua?</a>. Método, validación y límites en <code>docs/methodology/sar-water.md</code>.
      </p>
      <h2>Cómo se dibuja el agua del río en el mapa (S24)</h2>
      <p>
        El agua del mapa sale de tres cosas, todas con sus límites: (1) un <strong>relieve sin edificios ni árboles</strong> (FABDEM, derivado de
        Copernicus GLO-30; licencia CC BY-NC-SA 4.0) con los arroyos de OpenStreetMap «quemados» para que el agua entre por cauces más angostos que
        30 m; (2) la <strong>superficie del río entre estaciones</strong> de la DMH (Concepción, Rosario, Asunción, Villeta, Alberdi, Pilar…):
        solo el cero de la escala de Asunción es público, los demás son <strong>estimaciones de ±1 m o más</strong>; y (3) una <strong>comparación con agua
        observada por satélite</strong> (radar Sentinel-1 e imagen óptica Sentinel-2). Esa comparación sugería bajar el agua unos 1,5 m, pero el
        satélite no ve bajo techos ni árboles y en zonas con casas eso marcaba menos agua de la real (observación ciudadana en Limpio, 27-12-2026):
        desde entonces <strong>no se resta</strong>. Por eso, en campo abierto, el azul puede marcar agua de más. Las calles y rutas «probablemente anegadas» son las de OSM cuyo terreno queda bajo ese mismo nivel de agua: es una
        orientación, no un parte de transitabilidad. Números de la calibración, validación y límites en <code>docs/methodology/flood-simulation.md</code> (§S24).
      </p>
      <p>
        <strong>Corredor de los ríos Paraguay y Paraná (S31).</strong> Fuera de las zonas de detalle hay un mapa <strong>grueso (90 m)</strong> en una
        franja a lo largo del río Paraguay (de Vallemí a la confluencia) y del Paraná (de la confluencia a Encarnación). En el Paraná se usan escalas
        con cero oficial; no hay pronóstico, así que en fechas futuras se supone la última lectura, y en el embalse de Yacyretá el nivel lo fija la
        represa. Es una orientación: seguí siempre los avisos oficiales.
      </p>
      <h2>Categorías de información</h2>
      <ul className="cat-list">
        {CATEGORIES.map((c) => (
          <li key={c.id} className={`cat-${c.id}`}>
            <CategoryIcon shape={c.shape} />
            <span><strong>{c.name}.</strong> {c.text}</span>
          </li>
        ))}
      </ul>
      <h2 id="periodos-de-retorno">Períodos de retorno («1 en 100 años»)</h2>
      <p>
        Un nivel de «1 en 100 años» tiene <strong>1 % de probabilidad de alcanzarse o superarse en un año cualquiera</strong>; no es «una vez cada cien años».
        Mostramos dos cálculos separados: la tabla del BID (Nota Técnica IDB-TN-02494, Tabla 4, p. 74; GEV sobre 1904–2019) y el nuestro, con GEV y Gumbel sobre los máximos anuales publicados
        (ANNP 1980–2025 y serie reconstruida 1910–2025) con intervalos de confianza por bootstrap paramétrico. Es estadística del pasado: no es un pronóstico y supone un clima que no cambia.
        La etiqueta de la portada («nivel habitual», «crecida frecuente», «poco frecuente», «extraordinaria») sale solo de dónde cae el nivel de hoy en la tabla del BID (menos de 1 en 2; 2 a 10; 10 a 50; 50 o más años); no es un semáforo de riesgo ni una alerta.
        Detalle en <code>docs/methodology/return-periods.md</code>.
      </p>
      <h2 id="familias-afectadas">Familias evacuadas y afectadas</h2>
      <p>
        Son cifras de balances oficiales (Municipalidad de Asunción, SEN, Gobierno) tal como las citan la prensa o un organismo, cada una con su oración textual, su fecha y su enlace. No hacemos conteos propios, no sumamos
        cifras de distintas instituciones y no extrapolamos: si no hay cifra para un día, no se muestra. Detalle en <code>docs/data-sources/affected.md</code>.
      </p>
      <h2 id="otras-ciudades">El río en otras ciudades</h2>
      <p>
        Para cada estación del río Paraguay se muestra la última lectura publicada por la DMH y el cambio respecto de la lectura de <strong>exactamente 7 días antes</strong> (si falta ese día, se dice «sin lectura»; no se interpola).
        «Estable» significa un cambio de 3 cm o menos. Cada puerto tiene su propia escala: los números no se comparan entre ciudades.
      </p>
      <h2>Ubicación</h2>
      <p>
        Coordenadas, DMS, enlaces largos de Google Maps y Plus Codes se interpretan en tu navegador, sin
        consultar a nadie. Los enlaces cortos no se resuelven. El texto libre se envía a Nominatim
        (OpenStreetMap) solo cuando lo pedís, con un máximo de una consulta por segundo.
      </p>
    </>
  );
}
