import type { FindingCode, SourceRef } from '../core/types.ts';

/** Which schedule columns each kind of finding rests on, so they can be marked in both documents. */
const FIELDS: Record<FindingCode, RegExp> = {
  unfed_equipment: /^(tag|volts|phase|mca|mocp)$/i,
  orphan_circuit: /^(circuit|description)$/i,
  tag_variant: /^(tag|description)$/i,
  voltage_mismatch: /^(volts|phase|poles)$/i,
  phase_mismatch: /^(phase|poles)$/i,
  breaker_exceeds_mocp: /^(mocp|breaker.*)$/i,
  breaker_below_mca: /^(mca|breaker.*)$/i,
  conductor_undersized: /^(mca|wire)$/i,
  conductor_unknown: /^wire$/i,
  shared_breaker_exceeds_mocp: /^(mocp|breaker.*|description)$/i,
  grouped_fused: /^(mocp|breaker.*|description)$/i,
  reused_branch_circuit: /^(breaker.*|description)$/i,
  possible_match: /^(tag|description)$/i,
  no_panel_schedules: /^$/,
};

/** One document's row, field by field, with the fields the findings rest on marked. */
export function SourceCard({ source, codes, label, onShow }: { source: SourceRef; codes: FindingCode[]; label: string; onShow?: () => void }) {
  const fields = source.text.split(' · ').map((f) => {
    const i = f.indexOf(': ');
    return i < 0 ? { name: '', value: f } : { name: f.slice(0, i), value: f.slice(i + 2) };
  });
  const marked = (name: string) => codes.some((c) => FIELDS[c].test(name));
  return (
    <figure className="source">
      <figcaption>
        <span className="eyebrow">{label}</span>
        <span className="source-doc">{source.document}</span>
        <span className="source-loc">{source.location}</span>
      </figcaption>
      {onShow && (
        <button type="button" className="btn btn-small sheet-link" onClick={onShow}>
          View on the drawing
        </button>
      )}
      <dl className="fields">
        {fields.map((f, i) => (
          <div key={i} className={marked(f.name) ? 'field-row field-marked' : 'field-row'}>
            <dt>{f.name}</dt>
            <dd>{f.value}</dd>
          </div>
        ))}
      </dl>
    </figure>
  );
}

/** A spec sentence with the words a reading relies on marked in place. */
export function Quote({ text, marks = [] }: { text: string; marks?: string[] }) {
  const spans = marks
    .map((m) => ({ start: text.indexOf(m), end: text.indexOf(m) + m.length }))
    .filter((s) => s.start >= 0 && s.end > s.start)
    .sort((a, b) => a.start - b.start);
  const parts: (string | { mark: string })[] = [];
  let at = 0;
  for (const s of spans) {
    if (s.start < at) continue;
    if (s.start > at) parts.push(text.slice(at, s.start));
    parts.push({ mark: text.slice(s.start, s.end) });
    at = s.end;
  }
  if (at < text.length) parts.push(text.slice(at));
  return (
    <q className="quote">
      {parts.map((p, i) => (typeof p === 'string' ? p : <mark key={i}>{p.mark}</mark>))}
    </q>
  );
}
