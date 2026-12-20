'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useId, useRef, useState } from 'react';

export interface NavLink {
  href: string;
  label: string;
}

/** Menú principal: lista horizontal ≥ 860 px; botón hamburguesa accesible por debajo. */
export function NavMenu({ links }: { links: NavLink[] }) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const panelId = useId();
  const btn = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        btn.current?.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  const current = (href: string): boolean => {
    const p = (pathname ?? '/').replace(/\/+$/, '') || '/';
    const h = href.replace(/\/+$/, '') || '/';
    return h === '/' ? p === '/' : p === h || p.startsWith(`${h}/`);
  };

  return (
    <>
      <button
        ref={btn}
        type="button"
        className="nav-toggle"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((o) => !o)}
      >
        <span className="bars" aria-hidden="true"><i /></span>
        Menú
      </button>
      <nav id={panelId} className="nav-panel" data-open={open} aria-label="Principal">
        <ul className="nav">
          {links.map((l) => (
            <li key={l.href}>
              <Link href={l.href} prefetch={false} onClick={() => setOpen(false)} aria-current={current(l.href) ? 'page' : undefined}>
                {l.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </>
  );
}
