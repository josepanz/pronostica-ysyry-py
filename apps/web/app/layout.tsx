import type { Metadata } from 'next';
import { OfficialNotice } from '@/components/Notices';
import { SiteFooter, SiteHeader } from '@/components/SiteHeader';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'Pronostica PY — agua e inundaciones del Paraguay', template: '%s · Pronostica PY' },
  description:
    'Observatorio abierto de agua e inundaciones del Paraguay: datos públicos, fuentes y metodología a la vista.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es">
      <body>
        <a className="skip" href="#contenido">
          Saltar al contenido
        </a>
        <OfficialNotice />
        <SiteHeader />
        <main id="contenido" className="wrap">
          {children}
        </main>
        <SiteFooter />
      </body>
    </html>
  );
}
