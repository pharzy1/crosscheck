import { findingKey, type Rfi } from './rfi.ts';
import type { Analysis } from './analyze.ts';
import { canonicalTag } from './schedules.ts';
import type { Finding, ResponsibilityStatus, Role } from './types.ts';

/**
 * What an addendum changed: which problems it fixed, which it left, which it
 * created, and every schedule value and scope assignment that moved. Bidders
 * get addenda days before bid day and have to re-check everything; this is
 * the re-check.
 */

export interface FieldChange {
  tag: string;
  document: 'Mechanical schedule' | 'Panel schedule';
  field: string;
  before: string;
  after: string;
}

export interface ScopeChange {
  item: string;
  role: Role;
  before: ResponsibilityStatus | null;
  after: ResponsibilityStatus | null;
  /** Who each version names, e.g. "Div 23 vs Div 26" → "Div 26". */
  beforeParties: string;
  afterParties: string;
}

export interface AddendumDiff {
  resolved: Finding[];
  open: Finding[];
  introduced: Finding[];
  fieldChanges: FieldChange[];
  scopeChanges: ScopeChange[];
  /** RFIs from the earlier set that no longer need asking. */
  rfisClosed: Rfi[];
  rfisNew: Rfi[];
}

const fk = (f: Finding) => findingKey(f);

function compare(
  out: FieldChange[],
  tag: string,
  document: FieldChange['document'],
  before: Record<string, string> | null,
  after: Record<string, string> | null,
) {
  if (!before && after) out.push({ tag, document, field: 'Row', before: 'not shown', after: 'added' });
  else if (before && !after) out.push({ tag, document, field: 'Row', before: 'shown', after: 'removed' });
  else if (before && after) {
    for (const field of Object.keys(after)) {
      if (before[field] !== after[field]) out.push({ tag, document, field, before: before[field] ?? '', after: after[field] ?? '' });
    }
  }
}

const parties = (claims: { party: string }[]) => [...new Set(claims.map((c) => (c.party === 'others' ? 'Others' : `Div ${c.party}`)))].join(' vs ');

export function diffAnalyses(prev: Analysis, next: Analysis): AddendumDiff {
  const prevKeys = new Set(prev.coordination.findings.map(fk));
  const nextKeys = new Set(next.coordination.findings.map(fk));

  const fieldChanges: FieldChange[] = [];
  const eqFields = (a: Analysis, tag: string) => {
    const e = a.equipment.find((x) => canonicalTag(x.tag) === tag);
    return e ? { Volts: e.voltsText, Phase: String(e.phase), MCA: String(e.mca ?? '—'), MOCP: String(e.mocp ?? '—'), Disconnect: e.disconnect } : null;
  };
  const ckFields = (a: Analysis, tag: string) => {
    const r = a.coordination.rows.find((x) => x.circuit && canonicalTag(x.circuit.tag ?? '') === tag);
    const c = r?.circuit;
    return c ? { Circuit: `${c.panel}-${c.circuit}`, Breaker: `${c.breaker} A`, Poles: String(c.poles), Wire: c.wireText } : null;
  };
  const tags = [...new Set([...prev.coordination.rows, ...next.coordination.rows].map((r) => canonicalTag(r.tag)))];
  for (const tag of tags) {
    compare(fieldChanges, tag, 'Mechanical schedule', eqFields(prev, tag), eqFields(next, tag));
    compare(fieldChanges, tag, 'Panel schedule', ckFields(prev, tag), ckFields(next, tag));
  }

  const scopeChanges: ScopeChange[] = [];
  const keys = new Set([...prev.cells, ...next.cells].map((c) => `${c.item}\u0000${c.role}`));
  for (const k of keys) {
    const [item, role] = k.split('\u0000') as [string, Role];
    const a = prev.cells.find((c) => c.item === item && c.role === role);
    const b = next.cells.find((c) => c.item === item && c.role === role);
    const ap = a ? parties(a.claims) : '';
    const bp = b ? parties(b.claims) : '';
    if (a?.status !== b?.status || ap !== bp) {
      scopeChanges.push({ item, role, before: a?.status ?? null, after: b?.status ?? null, beforeParties: ap, afterParties: bp });
    }
  }

  const prevRfi = new Set(prev.rfis.map((r) => r.key));
  const nextRfi = new Set(next.rfis.map((r) => r.key));
  return {
    resolved: prev.coordination.findings.filter((f) => !nextKeys.has(fk(f))),
    open: next.coordination.findings.filter((f) => prevKeys.has(fk(f))),
    introduced: next.coordination.findings.filter((f) => !prevKeys.has(fk(f))),
    fieldChanges,
    scopeChanges,
    rfisClosed: prev.rfis.filter((r) => !nextRfi.has(r.key)),
    rfisNew: next.rfis.filter((r) => !prevRfi.has(r.key)),
  };
}
