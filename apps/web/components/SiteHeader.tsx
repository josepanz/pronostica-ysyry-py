import Link from 'next/link';
import { BrandMark } from './Icons';
import { NavMenu, type NavLink } from './NavMenu';
import { ThemePicker } from './ThemePicker';

const LINKS: NavLink[] = [
  { href: '/me-llega-el-agua/', label: '¿Me llega el agua?' },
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
          <BrandMark className="brand-mark" />
          <span className="brand-text">
            <span className="brand-name">Pronostica Ysyry PY</span>
            <span className="brand-sub">Agua e inundaciones del Paraguay</span>
          </span>
        </Link>
        <NavMenu links={LINKS} />
        <ThemePicker />
      </div>
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="wrap">
        <div className="footer-grid">
          <div>
            <h2>Proyecto</h2>
            <p>
              Observatorio abierto de agua e inundaciones del Paraguay. Código y datos en{' '}
              <a href="https://github.com/josepanz/pronostica-ysyry-py">github.com/josepanz/pronostica-ysyry-py</a>.
            </p>
          </div>
          <div>
            <h2>Fuentes</h2>
            <ul>
              <li>Estaciones y anuarios: DMH (Dirección de Meteorología e Hidrología)</li>
              <li>Lluvia: CHIRPS y Open-Meteo</li>
              <li>Relieve y cuerpos de agua: DEM y OpenStreetMap</li>
            </ul>
          </div>
          <div>
            <h2>Licencia y mapa</h2>
            <p>
              Código bajo AGPL-3.0. Los datos conservan la licencia de cada fuente (la de la DMH está sin verificar):
              ver <Link href="/datos/">catálogo de datos</Link> y <Link href="/metodologia/">metodología</Link>.
            </p>
            <p>
              Mapa base © <a href="https://www.openstreetmap.org/copyright">colaboradores de OpenStreetMap</a> vía
              OpenFreeMap.
            </p>
          </div>
        </div>
        <p className="footer-aviso">
          <strong>Estimación informativa, no constituye una alerta oficial ni sustituye indicaciones de las
          autoridades.</strong>
        </p>
      </div>
    </footer>
  );
}
