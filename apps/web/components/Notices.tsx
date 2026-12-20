import { DISCLAIMER } from '@/lib/config';
import type { Loaded } from '@/lib/data/load';

export const OFFICIAL_NOTICE =
  'Pronostica PY es una iniciativa ciudadana independiente. No es un servicio oficial ni emite alertas. Ante una emergencia seguí las indicaciones de la DMH y de la SEN.';

export const FORECAST_UNAVAILABLE =
  'Pronóstico aún no disponible: se publicará solo cuando esté validado contra datos históricos.';

/** Banda fija en el layout: aparece en todas las páginas. */
export function OfficialNotice() {
  return (
    <div className="official-notice" role="region" aria-label="Aviso de no oficialidad">
      <p className="wrap">
        <strong>Aviso:</strong> {OFFICIAL_NOTICE}
      </p>
    </div>
  );
}

export function Disclaimer() {
  return (
    <p className="disclaimer" role="note">
      <strong>Aviso:</strong> {DISCLAIMER}
    </p>
  );
}

/** Estado vacío / inválido honesto. Devuelve null si los datos están ok. */
export function DataProblem<T>({ loaded, what }: { loaded: Loaded<T>; what: string }) {
  if (loaded.status === 'ok') return null;
  if (loaded.status === 'missing') {
    return (
      <div className="empty" role="status">
        <strong>Sin datos publicados todavía.</strong> Todavía no hay {what} disponibles. No mostramos valores de
        ejemplo: cuando los pipelines publiquen, aparecerán acá.
      </div>
    );
  }
  return (
    <div className="empty empty-error" role="alert">
      <strong>Los datos publicados no pasaron la validación.</strong> No los mostramos para no engañar. Detalle
      técnico: {loaded.message}
    </div>
  );
}
