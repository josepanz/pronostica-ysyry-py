import Link from 'next/link';

const LINKS = [
  { href: '/', label: 'Inicio' },
  { href: '/estaciones/', label: 'Estaciones' },
  { href: '/mapa/', label: 'Mapa y consulta' },
  { href: '/escenarios/', label: 'Escenarios' },
  { href: '/eventos/1983/', label: 'Evento 1983' },
  { href: '/pronostico/', label: 'Pronóstico' },
  { href: '/datos/', label: 'Datos' },
  { href: '/metodologia/', label: 'Metodología' },
];

export function SiteHeader() {
  return (
    <header className="site-header">
      <div className="wrap header-row">
        <Link href="/" className="brand">
          Pronostica PY
          <span className="brand-sub">Agua e inundaciones del Paraguay</span>
        </Link>
        <nav aria-label="Principal">
          <ul className="nav">
            {LINKS.map((l) => (
              <li key={l.href}>
                <Link href={l.href}>{l.label}</Link>
              </li>
            ))}
          </ul>
        </nav>
      </div>
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="wrap">
        <p>
          <strong>Estimación informativa, no constituye una alerta oficial ni sustituye indicaciones de las
          autoridades.</strong>
        </p>
        <p>
          Proyecto abierto. Código y datos en{' '}
          <a href="https://github.com/josepanz/pronostica-py">github.com/josepanz/pronostica-py</a>. Mapa base ©{' '}
          <a href="https://www.openstreetmap.org/copyright">colaboradores de OpenStreetMap</a> vía OpenFreeMap.
        </p>
      </div>
    </footer>
  );
}
