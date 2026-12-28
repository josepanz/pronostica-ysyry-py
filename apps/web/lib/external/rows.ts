import type { ExternalSummary } from '../contracts';

export const METHOD_EASY_URL =
  'https://github.com/josepanz/pronostica-ysyry-py/blob/main/docs/methodology/como-pronosticamos.md';

export interface VariableRow {
  id: string;
  name: string;
  from: string;
  purpose: string;
  usage: string;
  verdict: string;
  dataUntil: string | null;
}

export interface KnownNumbers {
  /** Modelo elegido por horizonte en Asunción (outlook/…json). */
  modelByHorizon?: { horizon_days: number; model: string }[] | undefined;
  /** Correlación caudal GloFAS ↔ nivel DMH en Asunción (glofas-fit/…json). */
  glofasPearson?: number | null | undefined;
}

function chosenFor(model: string, numbers: KnownNumbers): string {
  if (!numbers.modelByHorizon) return 'Compite en cada prueba; todavía sin resultado publicado.';
  const days = numbers.modelByHorizon.filter((m) => m.model === model).map((m) => m.horizon_days);
  return days.length > 0
    ? `Hoy en Asunción es el método elegido a ${days.join(', ')} días.`
    : 'Compite en las pruebas, pero hoy en Asunción no es el método elegido en ningún plazo.';
}

const EXTERNAL_TEXT: Record<string, { name: string; from: string; purpose: string }> = {
  'ana-pantanal': {
    name: 'Más reglas del Pantanal (ANA Brasil)',
    from: 'Servicio abierto de la ANA de Brasil (sin cuenta).',
    purpose: 'Ver el agua que viene bajando antes de que llegue a Paraguay.',
  },
  'glofas-seasonal': {
    name: 'GloFAS estacional',
    from: 'Copernicus, portal EWDS (cuenta gratuita).',
    purpose: 'Caudal que un modelo espera para los próximos meses.',
  },
  'era5-land': {
    name: 'ERA5-Land',
    from: 'Copernicus, portal CDS (cuenta gratuita).',
    purpose: 'Saber cuán mojada está la cuenca alta: suelo, escurrimiento y lluvia desde 1950.',
  },
  seas5: {
    name: 'SEAS5',
    from: 'Copernicus, portal CDS (cuenta gratuita).',
    purpose: 'Si se esperan meses más lluviosos o más secos que lo normal.',
  },
  'gpm-imerg': {
    name: 'Lluvia por satélite (GPM IMERG)',
    from: 'NASA Earthdata (cuenta gratuita).',
    purpose: 'Cuánto llovió en cada parte de la cuenca en las últimas semanas.',
  },
  swot: {
    name: 'Altura desde el espacio (SWOT)',
    from: 'Satélite de NASA/CNES (sin cuenta).',
    purpose: 'Controlar las subidas y bajadas en tramos del río, incluso lejos de una regla.',
  },
  'cdse-sentinel1': {
    name: 'Agua vista por radar (Sentinel-1)',
    from: 'Copernicus Data Space (cuenta gratuita).',
    purpose: 'Comprobar cuánta superficie se cubre de agua en las zonas del mapa.',
  },
};

const PENDING = 'Todavía sin datos publicados.';

/** Una fila por fuente: las que ya se usaban y las externas. No inventa: sin dato publicado lo dice. */
export function variableRows(summary: ExternalSummary | null, numbers: KnownNumbers): VariableRow[] {
  const r = numbers.glofasPearson;
  const current: VariableRow[] = [
    {
      id: 'upstream',
      name: 'Reglas río arriba: Ladário y Porto Murtinho',
      from: 'ANA Brasil (sin cuenta).',
      purpose: 'El agua que está arriba tarda semanas en llegar.',
      usage: 'Modelo «ridge_up» de la perspectiva: nivel y cambios recientes de las dos reglas (lad_*, pm_*).',
      verdict: chosenFor('ridge_up', numbers),
      dataUntil: null,
    },
    {
      id: 'glofas',
      name: 'Caudal GloFAS de hoy',
      from: 'Copernicus, servido por Open-Meteo (sin cuenta).',
      purpose: 'Cuánta agua estima un modelo que lleva el río.',
      usage: 'Modelo «ridge_glofas»: nivel propio más el logaritmo del caudal (lq).',
      verdict:
        chosenFor('ridge_glofas', numbers) +
        (typeof r === 'number'
          ? ` Solo, se parece poco al nivel medido (correlación ${r.toLocaleString('es-PY', { maximumFractionDigits: 2 })}).`
          : ''),
      dataUntil: null,
    },
    {
      id: 'rain',
      name: 'Lluvia medida y estimada (estaciones EMAS y CHIRPS)',
      from: 'DMH Paraguay y UC Santa Barbara (sin cuenta).',
      purpose: 'Contexto de lo que llovió, cerca y en la cuenca alta.',
      usage: 'No entra en el pronóstico: solo contexto.',
      verdict:
        'La lluvia de la cuenca (CHIRPS) se probó: mejoraba un poco a 30–60 días y empeoraba a 100, por eso no se incorporó.',
      dataUntil: null,
    },
  ];
  const cards = new Map((summary?.sources ?? []).map((s) => [s.id, s]));
  const external = Object.entries(EXTERNAL_TEXT).map(([id, text]): VariableRow => {
    const card = cards.get(id);
    const has = card !== undefined && card.latest !== null;
    return {
      id,
      ...text,
      usage: 'No entra todavía en el pronóstico publicado.',
      verdict: has ? card.verdict.text : PENDING,
      dataUntil: has ? card.data_until : null,
    };
  });
  return [...current, ...external];
}
