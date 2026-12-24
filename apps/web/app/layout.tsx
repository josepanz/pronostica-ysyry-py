import type { Metadata, Viewport } from 'next';
import localFont from 'next/font/local';
import { OfficialNotice } from '@/components/Notices';
import { SiteFooter, SiteHeader } from '@/components/SiteHeader';
import { THEME_SCRIPT } from '@/lib/ux/theme';
import './globals.css';

const jakarta = localFont({
  src: [
    { path: './fonts/PlusJakartaSans-latin-ext.woff2', weight: '200 800', style: 'normal' },
    { path: './fonts/PlusJakartaSans-latin.woff2', weight: '200 800', style: 'normal' },
  ],
  variable: '--font-jakarta',
  display: 'swap',
});

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#0a2f57' },
    { media: '(prefers-color-scheme: dark)', color: '#06182b' },
  ],
};

export const metadata: Metadata = {
  title: { default: 'Pronostica Ysyry PY — agua e inundaciones del Paraguay', template: '%s · Pronostica Ysyry PY' },
  description:
    'Observatorio abierto de agua e inundaciones del Paraguay: datos públicos, fuentes y metodología a la vista.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es" className={jakarta.variable} suppressHydrationWarning>
      <head>
        {/* Antes del primer dibujo: aplica el tema elegido (sin parpadeo). */}
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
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
