import { Disclosure } from './Disclosure';

/** Teléfonos de emergencia: SOLO los verificados en una fuente oficial (con su URL y fecha de consulta). */
export const EMERGENCY_CONTACTS = [
  {
    id: '911',
    name: 'Sistema 911 (emergencias)',
    phone: '911',
    tel: '911',
    note: 'Número único para todo el país; la llamada es gratuita.',
    source: 'Ley N° 4739/2012, art. 4 (Congreso de la Nación)',
    url: 'https://www.bacn.gov.py/leyes-paraguayas/3143/crea-el-sistema-911-de-atencion-despacho-y-seguimiento-de-comunicaciones-de-emergencias',
    checked: '2026-12-23',
  },
  {
    id: 'sen',
    name: 'Secretaría de Emergencia Nacional (SEN)',
    phone: '(0986) 111-001 · (0983) 235-331',
    tel: '0986111001',
    note: 'Teléfonos de contacto de la sede central que publica la SEN.',
    source: 'Sitio oficial de la SEN, página de contacto',
    url: 'https://www.sen.gov.py/contacto',
    checked: '2026-12-23',
  },
] as const;

export function EmergencyBlock() {
  return (
    <section aria-labelledby="emergencia-title" id="telefonos-de-emergencia" data-testid="emergencia">
      <h2 id="emergencia-title">Teléfonos de emergencia</h2>
      <p className="emergency-line">
        {EMERGENCY_CONTACTS.map((c, i) => (
          <span key={c.id}>{i > 0 ? ' · ' : ''}<strong>{c.id === '911' ? '911' : 'SEN'}:</strong> <a className="emergency-num" href={`tel:${c.tel}`}>{c.phone}</a></span>
        ))}
      </p>
      <p className="muted"><strong>Pronostica Ysyry PY no es una alerta oficial</strong> y no atiende emergencias.</p>
      <Disclosure title="Fuentes de los teléfonos y aviso" memoryKey="emergencia-fuentes">
        <ul>
          {EMERGENCY_CONTACTS.map((c) => (
            <li key={c.id}>
              <strong>{c.name}</strong>: {c.note} Fuente: <a href={c.url} rel="noopener noreferrer" target="_blank">{c.source}</a>, consultada el {c.checked.split('-').reverse().join('-')}.
            </li>
          ))}
        </ul>
        <p>Ante peligro, llamá a los números de arriba y seguí las indicaciones de la SEN, la Municipalidad y la DMH. Solo mostramos teléfonos que pudimos comprobar en una fuente oficial.</p>
      </Disclosure>
    </section>
  );
}
