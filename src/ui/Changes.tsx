import type { AddendumDiff } from '../core/diff.ts';
import { STATUS_LABEL } from './Responsibility.tsx';

export function Changes({ diff, previousLabel }: { diff: AddendumDiff; previousLabel: string }) {
  const groups = [
    { label: 'Resolved', tone: 'ok', items: diff.resolved },
    { label: 'Still open', tone: 'warn', items: diff.open },
    { label: 'New in this version', tone: 'bad', items: diff.introduced },
  ] as const;
  return (
    <section className="panel changes" aria-labelledby="changes-h">
      <div className="panel-head">
        <h2 id="changes-h">What changed since {previousLabel}</h2>
        <span className="hint">
          {diff.rfisClosed.length} RFI{diff.rfisClosed.length === 1 ? '' : 's'} no longer needed · {diff.rfisNew.length} new
        </span>
      </div>
      <div className="change-groups">
        {groups.map((g) => (
          <div key={g.label} className={`change-group change-${g.tone}`}>
            <h3>
              {g.label} <span className="count">{g.items.length}</span>
            </h3>
            <ul>
              {g.items.map((f) => (
                <li key={`${f.tag}-${f.code}`}>{f.title}</li>
              ))}
              {g.items.length === 0 && <li className="muted">None</li>}
            </ul>
          </div>
        ))}
      </div>
      {diff.scopeChanges.length > 0 && (
        <>
          <h3 className="sub-h">Scope assignments that moved</h3>
          <ul className="change-list">
            {diff.scopeChanges.map((c) => (
              <li key={`${c.item}-${c.role}`}>
                <strong>
                  {c.item} ({c.role})
                </strong>
                : {c.before ? `${STATUS_LABEL[c.before]}, ${c.beforeParties}` : 'not addressed'} → {c.after ? `${STATUS_LABEL[c.after]}, ${c.afterParties}` : 'no longer addressed'}
              </li>
            ))}
          </ul>
        </>
      )}
      {diff.fieldChanges.length > 0 && (
        <details className="change-details">
          <summary className="sub-h">Schedule values that changed ({diff.fieldChanges.length})</summary>
          <div className="table-scroll">
            <table className="change-table">
              <thead>
                <tr>
                  <th scope="col">Tag</th>
                  <th scope="col">Document</th>
                  <th scope="col">Field</th>
                  <th scope="col">Before</th>
                  <th scope="col">After</th>
                </tr>
              </thead>
              <tbody>
                {diff.fieldChanges.map((c, i) => (
                  <tr key={i}>
                    <th scope="row">{c.tag}</th>
                    <td>{c.document}</td>
                    <td>{c.field}</td>
                    <td className="mono">{c.before}</td>
                    <td className="mono">{c.after}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </section>
  );
}
