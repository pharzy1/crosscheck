import { affectedEquipment } from '../core/rfi.ts';
import { ITEMS } from '../core/specs.ts';
import type { Division, Equipment, ResponsibilityCell, ResponsibilityStatus, Role, UnclearSentence } from '../core/types.ts';
import type { Reading } from '../llm/request.ts';
import { Quote } from './Evidence.tsx';

const ROLES: Role[] = ['furnish', 'install', 'wire'];
const ROLE_LABEL: Record<Role, string> = { furnish: 'Furnish', install: 'Install', wire: 'Wire' };

export const STATUS_LABEL: Record<ResponsibilityStatus, string> = {
  consistent: 'Agrees',
  'single-source': 'One section',
  gap: 'Gap',
  overlap: 'Overlap',
  conflict: 'Conflict',
};

export function divisionName(d: Division): string {
  return d === 'others' ? 'Others' : `Div ${d}`;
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
  const items = ITEMS.map((i) => i.item).filter((item) => cells.some((c) => c.item === item));
  const at = (item: string, role: Role) => cells.find((c) => c.item === item && c.role === role);
  return (
    <section className="panel" aria-labelledby="resp-h">
      <div className="panel-head">
        <h2 id="resp-h">Who furnishes, installs and wires it</h2>
        <span className="hint">Read from Divisions 23, 26 and 28 of the spec book</span>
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
                    const parties = [...new Set(c.claims.map((x) => x.party))];
                    return (
                      <td key={role}>
                        <button
                          type="button"
                          className={`resp-cell resp-${c.status}${selected === cellKey(c) ? ' is-selected' : ''}`}
                          aria-pressed={selected === cellKey(c)}
                          onClick={() => onSelect(cellKey(c))}
                        >
                          <span className="resp-status">{STATUS_LABEL[c.status]}</span>
                          <span className="resp-party">{parties.map(divisionName).join(' vs ')}</span>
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

export function CellDetail({ cell, equipment }: { cell: ResponsibilityCell; equipment: Equipment[] }) {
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
      {affected.length > 0 && (cell.status === 'gap' || cell.status === 'overlap' || cell.status === 'conflict') && (
        <p className="impact">
          Affects {affected.length} units on the mechanical schedule: {affected.map((e) => e.tag).join(', ')}.
        </p>
      )}
      <div className="sources">
        {cell.claims.map((c, i) => (
          <figure key={i} className="source">
            <figcaption>
              <span className="eyebrow">Says {divisionName(c.party)}</span>
              <span className="source-doc">{c.source.document}</span>
              <span className="source-loc">{c.source.location}</span>
            </figcaption>
            <Quote text={c.source.text} marks={[c.phrase]} />
            {c.qualifier && <p className="hint">Qualified: “{c.qualifier}”</p>}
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
  onAsk: (u: UnclearSentence) => void;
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
                ) : (
                  <button type="button" className="btn btn-small" disabled={r?.state === 'loading'} onClick={() => onAsk(u)}>
                    {r?.state === 'loading' ? 'Reading…' : 'Ask Reviewer'}
                  </button>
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
