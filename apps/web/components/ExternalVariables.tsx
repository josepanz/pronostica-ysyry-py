import { METHOD_EASY_URL, type VariableRow } from '@/lib/external/rows';

/** Tabla sobria de variables externas (S35). */
export function ExternalVariables({ rows }: { rows: VariableRow[] }) {
  return (
    <section>
      <h2 id="variables-externas">Variables externas: de dónde vienen y cómo se usan</h2>
      <p>
        Además del nivel del propio río miramos otros datos. A cada uno le tomamos el mismo «examen» con años pasados: entra
        al pronóstico solo si demuestra que ayuda. Todo es experimental, no oficial, solo de referencia y puede fallar.{' '}
        <a href={METHOD_EASY_URL} target="_blank" rel="noopener noreferrer">
          Cómo pronosticamos, explicado fácil
        </a>
        .
      </p>
      <div className="table-wide">
        <table>
          <thead>
            <tr>
              <th>Fuente</th>
              <th>De dónde se toma</th>
              <th>Para qué sirve</th>
              <th>Cómo entra en los cálculos</th>
              <th>Resultado de las pruebas</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <th scope="row">{r.name}</th>
                <td>{r.from}</td>
                <td>{r.purpose}</td>
                <td>{r.usage}</td>
                <td>
                  {r.verdict}
                  {r.dataUntil && <span className="muted"> Datos hasta {r.dataUntil}.</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
