import { affectedEquipment } from '../core/rfi.ts';
import { NOTE_ITEMS } from '../core/drawingNotes.ts';
import type { Division, Equipment, ResponsibilityCell, ResponsibilityClaim, ResponsibilityStatus, Role, UnclearSentence, UndefinedParty } from '../core/types.ts';
import type { Reading } from '../llm/request.ts';
import { Quote } from './Evidence.tsx';
import { SheetQuoteCard, type ShowBox } from './Quoted.tsx';

const ROLES: Role[] = ['furnish', 'install', 'wire'];
const ROLE_LABEL: Record<Role, string> = { furnish: 'Furnish', install: 'Install', wire: 'Wire' };

export const STATUS_LABEL: Record<ResponsibilityStatus, string> = {
  consistent: 'Agrees',
  'single-source': 'One source',
  gap: 'Gap',
  overlap: 'Overlap',
  ambiguous: 'Ambiguous',
  conflict: 'Conflict',
};

export function divisionName(d: Division): string {
  return d === 'others' ? 'Others' : `Div ${d}`;
}

/** The party as a person would say it: "Div 26", or the words on the sheet for anyone else ("Fan coil manufacturer"). */
export function partyName(c: ResponsibilityClaim): string {
  if (c.party !== 'others' || !c.partyLabel) return divisionName(c.party);
  const t = c.partyLabel.toLowerCase();
  return t.charAt(0).toUpperCase() + t.slice(1);
}

export const cellKey = (c: { item: string; role: Role }) => `${c.item}#${c.role}`;

export function ResponsibilityMatrix({
  cells,
  equipment,
  selected,
  onSelect,
}: {
  cells: ResponsibilityCell[];
  equipment: Equipment[];
  selected: string | null;
  onSelect: (key: string) => void;
}) {
  const items = NOTE_ITEMS.map((i) => i.item).filter((item) => cells.some((c) => c.item === item));
  const at = (item: string, role: Role) => cells.find((c) => c.item === item && c.role === role);
  return (
    <section className="panel" aria-labelledby="resp-h">
      <div className="panel-head">
        <h2 id="resp-h">Who furnishes, installs and wires it</h2>
        <span className="hint">Read from the specifications and from the notes on the drawings. Gaps and overlaps are candidate RFIs to confirm.</span>
      </div>
      <div className="table-scroll">
        <table className="resp">
          <thead>
            <tr>
              <th scope="col">Item</th>
              {ROLES.map((r) => (
                <th key={r} scope="col">
                  {ROLE_LABEL[r]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {items.map((item) => {
              const units = affectedEquipment(item, equipment).length;
              return (
                <tr key={item}>
                  <th scope="row">
                    {item}
                    {units > 0 && <span className="row-sub">{units} scheduled units</span>}
                  </th>
                  {ROLES.map((role) => {
                    const c = at(item, role);
                    if (!c) {
                      return (
                        <td key={role} className="resp-empty">
                          <span className="sr-only">Not addressed</span>—
                        </td>
                      );
                    }
                    const parties = [...new Set(c.claims.map(partyName))];
                    const how = c.claims.length && c.claims.every((x) => x.at?.general) ? 'assigned by general clause' : c.claims.length && c.claims.every((x) => x.at?.factory) ? 'factory item' : null;
                    return (
                      <td key={role}>
                        <button
                          type="button"
                          className={`resp-cell resp-${c.status}${c.severity === 'info' ? ' resp-info' : ''}${selected === cellKey(c) ? ' is-selected' : ''}`}
                          aria-pressed={selected === cellKey(c)}
                          onClick={() => onSelect(cellKey(c))}
                        >
                          <span className="resp-status">
                            {STATUS_LABEL[c.status]}
                            {c.severity === 'info' && ' · note'}
                          </span>
                          <span className="resp-party">{parties.length ? parties.join(' vs ') : 'No trade named'}</span>
                          {how && <span className="resp-how">{how}</span>}
                        </button>
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function CellDetail({ cell, equipment, onShowClaim, onShowBox }: { cell: ResponsibilityCell; equipment: Equipment[]; onShowClaim?: (c: ResponsibilityClaim) => void; onShowBox?: ShowBox }) {
  const affected = affectedEquipment(cell.item, equipment);
  return (
    <div className="detail">
      <p className="eyebrow">
        {cell.item} · {ROLE_LABEL[cell.role]}
      </p>
      <h3>
        <span className={`badge badge-resp-${cell.status}`}>{STATUS_LABEL[cell.status]}</span>
      </h3>
      <p>{cell.summary}</p>
      {cell.why && <p className="banner banner-info">{cell.why}</p>}
      {cell.evidence && cell.evidence.length > 0 && (
        <div className="sources">
          {cell.evidence.map((t, i) => (
            <SheetQuoteCard key={i} t={t} onShow={onShowBox} />
          ))}
        </div>
      )}
      {affected.length > 0 && (cell.status === 'gap' || cell.status === 'overlap' || cell.status === 'ambiguous' || cell.status === 'conflict') && (
        <p className="impact">
          Affects {affected.length} units on the mechanical schedule: {affected.map((e) => e.tag).join(', ')}.
        </p>
      )}
      <div className="sources">
        {cell.claims.map((c, i) => (
          <figure key={i} className="source">
            <figcaption>
              <span className="eyebrow">Says {partyName(c)}</span>
              <span className="source-doc">{c.source.document}</span>
              <span className="source-loc">{c.source.location}</span>
            </figcaption>
            <Quote text={c.source.text} marks={c.at ? c.at.quotes.filter((q) => q.label !== 'sentence' && q.box.page === c.at!.page && c.source.text.includes(q.text)).map((q) => q.text) : [c.phrase]} />
            {c.at?.implied && <p className="hint">Party implied: {c.at.implied}.</p>}
            {c.qualifier && <p className="hint">Qualified: “{c.qualifier}”</p>}
            {c.at && onShowClaim && (
              <button type="button" className="btn btn-small sheet-link" onClick={() => onShowClaim(c)}>
                View on the drawing
              </button>
            )}
          </figure>
        ))}
      </div>
    </div>
  );
}

export type ReviewState =
  | { state: 'loading' }
  | { state: 'done'; reading: Reading }
  | { state: 'error'; message: string };

export function UnclearList({
  unclear,
  reviews,
  onAsk,
  onAccept,
  onDismiss,
}: {
  unclear: UnclearSentence[];
  reviews: Record<string, ReviewState | undefined>;
  /** Absent in the static demo, which has no server: the reviewer is off and each sentence stays an RFI. */
  onAsk?: (u: UnclearSentence) => void;
  onAccept: (u: UnclearSentence, reading: Extract<Reading, { status: 'read' }>) => void;
  onDismiss: (u: UnclearSentence) => void;
}) {
  if (unclear.length === 0) return null;
  return (
    <section className="panel" aria-labelledby="unclear-h">
      <div className="panel-head">
        <h2 id="unclear-h">Sentences that don't say who</h2>
        <span className="hint">These name an item but no division. Each is drafted as an RFI unless someone reads it.</span>
      </div>
      <ul className="queue">
        {unclear.map((u) => {
          const key = unclearKey(u);
          const r = reviews[key];
          return (
            <li key={key} className="queue-item">
              <p className="eyebrow">
                {u.item} · {u.source.document}, {u.source.location}
              </p>
              <Quote text={u.source.text} marks={r?.state === 'done' && r.reading.status === 'read' ? r.reading.claims.map((c) => c.quote) : []} />
              {r?.state === 'done' && <ReadingView reading={r.reading} />}
              {r?.state === 'error' && (
                <p className="banner banner-error" role="alert">
                  {r.message}
                </p>
              )}
              <div className="queue-actions">
                {r?.state === 'done' && r.reading.status === 'read' ? (
                  <>
                    <button type="button" className="btn btn-primary btn-small" onClick={() => onAccept(u, r.reading as Extract<Reading, { status: 'read' }>)}>
                      Accept reading
                    </button>
                    <button type="button" className="btn btn-small" onClick={() => onDismiss(u)}>
                      Keep as RFI
                    </button>
                  </>
                ) : onAsk ? (
                  <button type="button" className="btn btn-small" disabled={r?.state === 'loading'} onClick={() => onAsk(u)}>
                    {r?.state === 'loading' ? 'Reading…' : 'Ask Reviewer'}
                  </button>
                ) : (
                  <span className="hint">The AI reviewer is off in this demo; this sentence stays an RFI.</span>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export const unclearKey = (u: UnclearSentence) => `${u.item}\u0000${u.source.text}`;

function ReadingView({ reading }: { reading: Reading }) {
  if (reading.status === 'rejected') {
    return <p className="suggestion suggestion-bad">The reviewer's answer didn't quote the sentence, so it was discarded. {reading.problems.join(' ')}</p>;
  }
  if (reading.status === 'undetermined') {
    return (
      <p className="suggestion">
        <strong>Reviewer: can't tell from this sentence.</strong> {reading.rationale} It stays an RFI.
      </p>
    );
  }
  return (
    <div className="suggestion">
      <strong>Reviewer reads:</strong>{' '}
      {reading.claims.map((c) => `${ROLE_LABEL[c.role].toLowerCase()} by ${divisionName(c.party)}`).join(', ')}.
      <p className="hint">{reading.rationale}</p>
    </div>
  );
}

/** Trades the drawing notes name but never assign any work to. */
export function UndefinedParties({ parties, onShow, onShowSupport }: { parties: UndefinedParty[]; onShow?: (u: UndefinedParty) => void; onShowSupport?: ShowBox }) {
  if (parties.length === 0) return null;
  return (
    <section className="panel" aria-labelledby="parties-h">
      <div className="panel-head">
        <h2 id="parties-h">Named, but scope not defined</h2>
        <span className="hint">A trade the notes mention that no note, schedule or section gives any work to. Candidate RFIs to confirm.</span>
      </div>
      <ul className="queue">
        {parties.map((u) => (
          <li key={u.name} className="queue-item">
            <p className="eyebrow">
              {u.name} · Sheet {u.sheet}, p. {u.quote.box.page}
              {u.items.length > 0 && ` · in a note about ${u.items.join(', ').toLowerCase()}`}
            </p>
            <Quote text={u.sentence} marks={[u.quote.text]} />
            {u.support && u.support.length > 0 && (
              <>
                <p className="hint">Supporting evidence that {u.name.toLowerCase()} work is in the set:</p>
                <div className="sources">
                  {u.support.map((t, i) => (
                    <SheetQuoteCard key={i} t={t} onShow={onShowSupport} />
                  ))}
                </div>
              </>
            )}
            {onShow && (
              <div className="queue-actions">
                <button type="button" className="btn btn-small" onClick={() => onShow(u)}>
                  View on the drawing
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
