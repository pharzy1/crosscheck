import { citedSheets, citesOnPage, topRfis, type Rfi } from '../core/rfi.ts';
import type { CrossFinding, CrossValue } from '../core/threeDocs.ts';
import type { NoteQuestion, SheetText } from '../core/types.ts';
import { SeverityBadge } from './Coordination.tsx';

export type ShowBox = (where: { sheet: string; box: SheetText['box']; doc?: number }, label: string, field?: string) => void;
/** Open a sheet with every cell and phrase in `cites` boxed (all on one page), zoomed so they are all on screen. */
export type ShowCites = (cites: SheetText[], label: string) => void;

/** A phrase quoted from a sheet, with a link to see it in place. */
export function SheetQuoteCard({ t, onShow }: { t: SheetText; onShow?: ShowBox }) {
  return (
    <figure className="source">
      <figcaption>
        <span className="source-doc">Sheet {t.where}</span>
        <span className="source-loc">p. {t.box.page}</span>
      </figcaption>
      <q className="quote">{t.text}</q>
      {onShow && (
        <button type="button" className="btn btn-small sheet-link" onClick={() => onShow(t, `Sheet ${t.where}`)}>
          View on the drawing
        </button>
      )}
    </figure>
  );
}

/** Responsibilities no sheet assigns, and things the notes leave to confirm. */
export function NoteQuestions({ questions, onShow }: { questions: NoteQuestion[]; onShow?: ShowBox }) {
  if (questions.length === 0) return null;
  return (
    <section className="panel" aria-labelledby="questions-h">
      <div className="panel-head">
        <h2 id="questions-h">Not assigned, or to confirm</h2>
        <span className="hint">Read from the notes. Candidate RFIs for a person to confirm on the sheets.</span>
      </div>
      <ul className="queue">
        {questions.map((q) => (
          <li key={q.key} className="queue-item">
            <p className="eyebrow">{q.kind === 'not_assigned' ? 'Responsibility not assigned' : 'Confirm'}</p>
            <strong>{q.subject}</strong>
            <p>{q.detail}</p>
            <div className="sources">
              {q.quotes.map((t, i) => (
                <SheetQuoteCard key={i} t={t} onShow={onShow} />
              ))}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function ValueRow({ v, onShow }: { v: CrossValue; onShow?: ShowBox }) {
  return (
    <div className="field-row">
      <dt>
        {v.sheet} · {v.what}
      </dt>
      <dd>
        <span className="mono">{v.value}</span>
        {onShow && v.box && (
          <button type="button" className="btn btn-small sheet-link" onClick={() => onShow({ sheet: v.sheet, box: v.box!, doc: v.doc }, `${v.sheet}: ${v.what} ${v.value}`, v.what)}>
            View
          </button>
        )}
      </dd>
    </div>
  );
}

/** The mechanical schedule, the electrical connection schedule and the panel schedules, compared pair by pair. */
export function CrossChecks({ findings, onShow }: { findings: CrossFinding[]; onShow?: ShowBox }) {
  return (
    <section className="panel" aria-labelledby="cross-h">
      <div className="panel-head">
        <h2 id="cross-h">Three schedules, compared</h2>
        <span className="hint">Mechanical equipment schedule, electrical connection schedule and panel schedules: voltage, phase, MCA, MOCP, breaker and circuit. Each difference is a candidate to confirm, with both values boxed on their sheets.</span>
      </div>
      {findings.length === 0 ? (
        <p className="ok-text">The three schedules agree.</p>
      ) : (
        <ul className="findings">
          {findings.map((f) => (
            <li key={f.id} className={`finding finding-${f.severity}`}>
              <SeverityBadge severity={f.severity} />
              <strong>{f.title}</strong>
              <p>{f.detail}</p>
              {f.values.length > 0 && <dl className="fields">{f.values.map((v, i) => <ValueRow key={i} v={v} onShow={onShow} />)}</dl>}
              {f.quotes.length > 0 && (
                <div className="sources">
                  {f.quotes.map((t, i) => (
                    <SheetQuoteCard key={i} t={t} onShow={onShow} />
                  ))}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}


export function TopFindings({ rfis, onShow, onIntent }: { rfis: Rfi[]; onShow?: ShowCites; onIntent?: () => void }) {
  const top = topRfis(rfis);
  if (top.length === 0) return null;
  return (
    <section className="panel top-findings" aria-labelledby="top-h">
      <div className="panel-head">
        <h2 id="top-h">Top findings</h2>
        <span className="hint">The highest-ranked RFIs. Candidates to confirm on the sheets, not verdicts on the design.</span>
      </div>
      <ol className="top-list">
        {top.map((r) => (
          <li key={r.key}>
            <strong>
              {r.number}: {r.subject}
            </strong>
            <p>{r.stake}</p>
            <div className="top-links">
              {citedSheets(r).map((c, i) =>
                onShow ? (
                  <button key={i} type="button" className="btn btn-small" onPointerEnter={onIntent} onFocus={onIntent} onClick={() => onShow(citesOnPage(r, c), `${r.number} on ${c.sheet}: ${r.subject}`)}>
                    View on the drawing · {c.sheet}
                  </button>
                ) : (
                  <span key={i} className="muted">
                    {c.sheet}, p. {c.box.page}
                  </span>
                ),
              )}
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
