import { affectedEquipment, findingKey, scopeKey, unclearRfiKey, type Rfi } from './rfi.ts';
import type { Division, Equipment, Finding, ResponsibilityCell, Role, UnclearSentence } from './types.ts';

/**
 * A bidder's scope letter, drafted from the same evidence as the RFIs: what
 * the price includes, what it leaves to other trades, and where the documents
 * disagree, with the bidder choosing how to carry each disagreement.
 *
 * A subcontractor who prices a scope gap without saying so either eats the
 * cost or loses the argument after award. Saying it in the bid, with the
 * section and paragraph, is what wins that argument.
 */

export type Trade = '23' | '26' | '28';

export const TRADES: { value: Trade; label: string }[] = [
  { value: '26', label: 'Electrical (Division 26)' },
  { value: '23', label: 'Mechanical (Division 23)' },
  { value: '28', label: 'Fire alarm (Division 28)' },
];

export type Carry = 'include' | 'exclude';

export interface ScopeLine {
  kind: 'inclusion' | 'exclusion' | 'clarification';
  text: string;
  /** Section and paragraph, or schedule and row, the line rests on. */
  references: string[];
  /** RFI that asks the question this line answers for now. */
  rfi: string | null;
  /** For disagreements: a key the bidder sets to include or exclude, and what it defaults to. */
  choice: { key: string; value: Carry } | null;
}

export interface ScopeLetter {
  trade: Trade;
  inclusions: ScopeLine[];
  exclusions: ScopeLine[];
  clarifications: ScopeLine[];
}

const DIV = (d: Division) => (d === 'others' ? 'others' : `Division ${d}`);

function joinList(xs: string[]): string {
  return xs.length <= 1 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`;
}

function refsOf(cells: ResponsibilityCell[]): string[] {
  return [...new Set(cells.flatMap((c) => c.claims.map((x) => `${x.source.document}, ${x.source.location}`)))];
}

const ROLE_PAST: Record<Role, string> = { furnish: 'furnished', install: 'installed', wire: 'wired' };

function scopeOf(item: string, equipment: Equipment[]): string {
  const units = affectedEquipment(item, equipment);
  return units.length > 0 ? ` (${units.length} scheduled units: ${units.map((e) => e.tag).join(', ')})` : '';
}

/** Draft the scope letter for one trade. `choices` holds the bidder's decision for each disagreement. */
export function scopeLetter(
  trade: Trade,
  cells: ResponsibilityCell[],
  unclear: UnclearSentence[],
  findings: Finding[],
  rfis: Rfi[],
  equipment: Equipment[],
  choices: Record<string, Carry> = {},
): ScopeLetter {
  const rfiFor = new Map(rfis.map((r) => [r.key, r.number]));
  const inclusions: ScopeLine[] = [];
  const exclusions: ScopeLine[] = [];
  const clarifications: ScopeLine[] = [];

  // Settled items: every section names the same party.
  const settled = new Map<string, ResponsibilityCell[]>();
  const disputed = new Map<string, ResponsibilityCell[]>();
  for (const c of cells) {
    const party = c.claims[0]!.party;
    if (c.status === 'consistent' || c.status === 'single-source') {
      const k = `${c.item}\u0000${party}`;
      settled.set(k, [...(settled.get(k) ?? []), c]);
    } else {
      const k = `${c.item}\u0000${c.status}`;
      disputed.set(k, [...(disputed.get(k) ?? []), c]);
    }
  }

  for (const group of settled.values()) {
    const { item } = group[0]!;
    const party = group[0]!.claims[0]!.party;
    const roles = joinList(group.map((c) => ROLE_PAST[c.role]));
    const line: ScopeLine = { kind: 'inclusion', text: '', references: refsOf(group), rfi: null, choice: null };
    if (party === trade) {
      inclusions.push({ ...line, text: `${item}, ${roles}${scopeOf(item, equipment)}.` });
    } else {
      exclusions.push({ ...line, kind: 'exclusion', text: `${item}, ${roles} by ${DIV(party)}.` });
    }
  }

  for (const group of disputed.values()) {
    const { item, status } = group[0]!;
    const roles = joinList(group.map((c) => c.role));
    const claims = group.flatMap((c) => c.claims);
    const namesUs = claims.filter((x) => x.party === trade);
    if (namesUs.length === 0 && !claims.some((x) => x.sectionDivision === trade)) continue;
    const key = scopeKey(item, status);
    // Default to carrying it: if both trades exclude an overlap, it becomes a gap.
    const value: Carry = choices[key] ?? 'include';
    const said = [...new Map(claims.map((x) => [`${x.source.document}|${x.party}`, x])).values()]
      .map((x) => `${x.source.document} (${x.source.location}) assigns it to ${DIV(x.party)}`)
      .join('; ');
    const scope = scopeOf(item, equipment);
    let text: string;
    if (status === 'gap') {
      text =
        value === 'include'
          ? `${item}${scope}: the specifications do not assign the ${roles} scope to any division (${said}). Our price includes it. We will credit it if the answer to the RFI assigns it to another trade.`
          : `${item}${scope}: the specifications do not assign the ${roles} scope to any division (${said}). Our price excludes it pending the answer to the RFI.`;
    } else {
      text =
        value === 'include'
          ? `${item}${scope}: the ${roles} scope is assigned to more than one division (${said}). Our price includes it; we will credit it if the answer to the RFI assigns it to the other trade.`
          : `${item}${scope}: the ${roles} scope is assigned to more than one division (${said}). Our price excludes it; we understand the other trade carries it.`;
    }
    clarifications.push({ kind: 'clarification', text, references: refsOf(group), rfi: rfiFor.get(key) ?? null, choice: { key, value } });
  }

  for (const u of unclear) {
    const elsewhere = cells.filter((c) => c.item === u.item);
    const ours = elsewhere.filter((c) => c.claims.some((x) => x.party === trade));
    if (u.sectionDivision !== trade && ours.length === 0) continue;
    const byParty = new Map<Division, string[]>();
    for (const c of elsewhere) {
      const p = c.claims[0]!.party;
      byParty.set(p, [...(byParty.get(p) ?? []), ROLE_PAST[c.role]]);
    }
    const basis = elsewhere.length
      ? `We have followed ${refsOf(elsewhere).join('; ')}: ${joinList([...byParty].map(([p, rs]) => `${joinList(rs)} by ${DIV(p)}`))}.`
      : 'We have not included it.';
    clarifications.push({
      kind: 'clarification',
      text: `${u.item}: ${u.source.document} (${u.source.location}) does not say which division carries it. ${basis}`,
      references: [`${u.source.document}, ${u.source.location}`],
      rfi: rfiFor.get(unclearRfiKey(u)) ?? null,
      choice: null,
    });
  }

  // Schedule conflicts: the electrical bidder prices circuits, the mechanical bidder prices equipment.
  const actionable = findings.filter((f) => f.severity !== 'info');
  if (trade === '26') {
    for (const f of actionable) {
      const text =
        f.code === 'unfed_equipment'
          ? `${f.tag}: no branch circuit is shown. Our price does not include one; we will price it when the panel and circuit are identified.`
          : f.code === 'orphan_circuit'
            ? `${f.tag}: the circuit shown on the panel schedule serves equipment that is not on the mechanical schedule. Our price includes the circuit as drawn; we will credit it if the equipment was deleted.`
            : `${f.tag}: ${f.title.replace(/^\S+ /, '')}. Our price follows the panel schedule as drawn; changes to breaker, conductor or voltage after award will be priced as a change.`;
      clarifications.push({ kind: 'clarification', text, references: [...new Set(f.evidence.map((s) => `${s.document}, ${s.location}`))], rfi: rfiFor.get(findingKey(f)) ?? null, choice: null });
    }
  } else if (trade === '23') {
    for (const f of actionable.filter((x) => x.code === 'voltage_mismatch' || x.code === 'phase_mismatch')) {
      clarifications.push({
        kind: 'clarification',
        text: `${f.tag}: ${f.title.replace(/^\S+ /, '')}. Our price is for the unit as scheduled; a different voltage or phase will be priced as a change.`,
        references: [...new Set(f.evidence.map((s) => `${s.document}, ${s.location}`))],
        rfi: rfiFor.get(findingKey(f)) ?? null,
        choice: null,
      });
    }
  }

  return { trade, inclusions, exclusions, clarifications };
}

export function scopeLetterText(letter: ScopeLetter, project: string): string {
  const trade = TRADES.find((t) => t.value === letter.trade)!.label;
  const section = (title: string, lines: ScopeLine[], start: number) =>
    lines.length === 0
      ? []
      : [
          title,
          ...lines.map((l, i) => {
            const cite = [l.references.join('; '), l.rfi ? `see ${l.rfi}` : ''].filter(Boolean).join('; ');
            return `  ${start + i}. ${l.text}${cite ? ` [${cite}]` : ''}`;
          }),
          '',
        ];
  let n = 1;
  const parts: string[] = [`Scope of work: ${trade}`, `Project: ${project}`, ''];
  for (const [title, lines] of [
    ['Inclusions', letter.inclusions],
    ['Exclusions (by others)', letter.exclusions],
    ['Clarifications', letter.clarifications],
  ] as const) {
    parts.push(...section(title, lines, n));
    n += lines.length;
  }
  parts.push('Draft for review. Confirm every line against the bid documents before submitting.');
  return parts.join('\n');
}
