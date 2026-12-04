import { useEffect, useRef } from 'react';
import type { Analysis } from '../core/analyze.ts';
import type { AddendumDiff } from '../core/diff.ts';
import { affectedEquipment, citedSheets, citesOnPage, topRfis } from '../core/rfi.ts';
import type { ShowCites } from './Quoted.tsx';
import { STATUS_LABEL } from './Responsibility.tsx';

/** One printable page for the estimator or PM: the counts, what must be fixed, the scope disputes and the RFIs to send. */
export function Report({ a, project, source, diff, onClose, onShow }: { a: Analysis; project: string; source?: string; diff: AddendumDiff | null; onClose: () => void; onShow?: ShowCites }) {
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const today = new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
  const f = a.coordination.findings.filter((x) => x.severity !== 'info');
  const disputes = new Map<string, typeof a.cells>();
  for (const c of a.cells.filter((x) => (x.status === 'gap' || x.status === 'overlap' || x.status === 'ambiguous' || x.status === 'conflict') && x.severity !== 'info')) {
    const k = `${c.item}\u0000${c.status}`;
    disputes.set(k, [...(disputes.get(k) ?? []), c]);
  }

  return (
    <div className="report-backdrop" role="dialog" aria-modal="true" aria-labelledby="report-title">
      <article className="report">
        <div className="report-toolbar no-print">
          <button type="button" className="btn btn-primary" onClick={() => window.print()}>
            Print or save as PDF
          </button>
          <button type="button" className="btn" onClick={onClose} ref={closeRef}>
            Close
          </button>
        </div>
        <header>
          <p className="eyebrow">Mechanical–electrical coordination review · {today}</p>
          <h1 id="report-title">{project}</h1>
          <p className="report-sub">
            {a.coordination.equipmentCount} scheduled units checked against {a.coordination.circuitCount} equipment circuits;{' '}
            {a.cells.length} scope assignments read from the specifications.
          </p>
        </header>

        <dl className="report-stats">
          <div>
            <dt>Conflicts</dt>
            <dd>{f.filter((x) => x.severity === 'must-fix').length}</dd>
          </div>
          <div>
            <dt>To verify</dt>
            <dd>{f.filter((x) => x.severity === 'check').length}</dd>
          </div>
          <div>
            <dt>Scope disputes</dt>
            <dd>{disputes.size}</dd>
          </div>
          <div>
            <dt>RFIs</dt>
            <dd>{a.rfis.length}</dd>
          </div>
        </dl>

        <section>
          <h2>Top findings</h2>
          <ol>
            {topRfis(a.rfis).map((r) => (
              <li key={r.key}>
                <strong>
                  {r.number}: {r.subject}
                </strong>
                <p>{r.stake}</p>
                <p className="report-src">
                  {citedSheets(r).map((c, i) => (
                    <span key={i}>
                      {i > 0 && ' · '}
                      {c.sheet}, p. {c.box.page}{' '}
                      {onShow && (
                        <button type="button" className="btn btn-small no-print" onClick={() => onShow(citesOnPage(r, c), `${r.number} on ${c.sheet}: ${r.subject}`)}>
                          View on the drawing
                        </button>
                      )}
                    </span>
                  ))}
                </p>
              </li>
            ))}
          </ol>
        </section>

        {diff && (
          <section>
            <h2>Since the previous issue</h2>
            <p>
              {diff.resolved.length} resolved, {diff.open.length} still open, {diff.introduced.length} new.{' '}
              {diff.introduced.length > 0 && <>New: {diff.introduced.map((x) => x.title).join('; ')}.</>}
            </p>
            {diff.scopeChanges.length > 0 && (
              <p>
                Scope moved:{' '}
                {diff.scopeChanges.map((c) => `${c.item} (${c.role}) ${c.before ? STATUS_LABEL[c.before].toLowerCase() : 'none'} → ${c.after ? STATUS_LABEL[c.after].toLowerCase() : 'none'}`).join('; ')}.
              </p>
            )}
          </section>
        )}

        <section>
          <h2>Schedule conflicts</h2>
          {f.length === 0 ? (
            <p>None found.</p>
          ) : (
            <table className="report-table">
              <thead>
                <tr>
                  <th scope="col">Tag</th>
                  <th scope="col">Problem</th>
                  <th scope="col">Sources</th>
                </tr>
              </thead>
              <tbody>
                {f.map((x) => (
                  <tr key={x.id}>
                    <th scope="row">{x.tag}</th>
                    <td>
                      <span className={`report-badge badge badge-${x.severity}`}>{x.severity === 'must-fix' ? 'Conflict' : 'Verify'}</span> {x.title}
                    </td>
                    <td className="report-src">{x.evidence.map((s) => `${s.document}, ${s.location}`).join('; ')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        <section>
          <h2>Scope disputes</h2>
          {disputes.size === 0 ? (
            <p>None found.</p>
          ) : (
            <table className="report-table">
              <thead>
                <tr>
                  <th scope="col">Item</th>
                  <th scope="col">Dispute</th>
                  <th scope="col">Sections</th>
                </tr>
              </thead>
              <tbody>
                {[...disputes.values()].map((cs) => {
                  const units = affectedEquipment(cs[0]!.item, a.equipment).length;
                  return (
                    <tr key={`${cs[0]!.item}-${cs[0]!.status}`}>
                      <th scope="row">{cs[0]!.item}</th>
                      <td>
                        {STATUS_LABEL[cs[0]!.status]} ({cs.map((c) => c.role).join(', ')}){units > 0 ? `, ${units} units` : ''}
                      </td>
                      <td className="report-src">{[...new Set(cs.flatMap((c) => c.claims.map((x) => `${x.source.document.replace(/^Section (\S+ \S+ \S+).*/, 'Section $1')} → Div ${x.party}`)))].join('; ')}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </section>

        <section>
          <h2>RFIs to send</h2>
          <ol className="report-rfis">
            {a.rfis.map((r) => (
              <li key={r.number}>
                <strong>{r.number}</strong> {r.subject}
              </li>
            ))}
          </ol>
        </section>
        <p className="report-foot">
          Candidates for the engineer of record to confirm, not verdicts.{source && <> Drawings: {source}.</>} Generated by Crosscheck (github.com/pharzy1/crosscheck), built by Pharrel
          Anokye-Adisi.
        </p>
      </article>
    </div>
  );
}
