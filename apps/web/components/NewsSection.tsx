import type { News } from '@/lib/contracts';
import type { Loaded } from '@/lib/data/load';
import { dataUrl } from '@/lib/config';
import { formatDate } from '@/lib/series';
import { Disclosure } from './Disclosure';
import { DataProblem } from './Notices';
import styles from './NewsSection.module.css';

export const NEWS_NOTICE = 'Titulares recolectados automáticamente de medios públicos; no los verificamos; leé la nota original.';

const SHOWN = 15;

/** Fecha local de Paraguay (DD-MM-AAAA) de un instante UTC. */
export function localDate(instant: string): string {
  return formatDate(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Asuncion' }).format(new Date(instant)));
}

/** «Qué dice la prensa» (S30): solo título, medio, fecha y enlace a la nota original. Sin datos todavía, no se muestra. */
export function NewsSection({ news }: { news: Loaded<News> }) {
  if (news.status === 'missing' || (news.status === 'ok' && news.data.items.length === 0)) return null;
  return (
    <section aria-labelledby="prensa-title" data-testid="prensa">
      <h2 id="prensa-title">Qué dice la prensa</h2>
      <p className="muted">
        {NEWS_NOTICE} Función experimental de un proyecto ciudadano <strong>no oficial</strong>.
      </p>
      <DataProblem loaded={news} what="titulares de prensa" />
      {news.status === 'ok' && (
        <Disclosure title="Ver los últimos titulares" memoryKey="home-prensa" testId="prensa-lista">
          <ul className={styles.list}>
            {news.data.items.slice(0, SHOWN).map((item) => (
              <li key={item.url}>
                <span className={styles.meta}>
                  <time dateTime={item.published_at}>{localDate(item.published_at)}</time> · {item.outlet}
                </span>
                <a href={item.url} target="_blank" rel="noopener noreferrer">
                  {item.title}
                </a>
              </li>
            ))}
          </ul>
          <p className={styles.meta}>
            Última actualización: {localDate(news.data.updated_at)}. <a href={dataUrl('news/latest.json')}>Ver todos (JSON)</a>
          </p>
        </Disclosure>
      )}
    </section>
  );
}
