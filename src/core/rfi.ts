import { canonicalTag } from './schedules.ts';
import type { CrossFinding } from './threeDocs.ts';
import type { Equipment, Finding, NoteQuestion, ResponsibilityCell, ResponsibilityStatus, UndefinedParty, UnclearSentence } from './types.ts';

export const findingKey = (f: Pick<Finding, 'tag' | 'code'>) => `finding:${canonicalTag(f.tag)}:${f.code}`;
export const scopeKey = (item: string, status: ResponsibilityStatus) => `scope:${item}:${status}`;
export const unclearRfiKey = (u: Pick<UnclearSentence, 'item' | 'section'>) => `unclear:${u.item}:${u.section}`;

/** Equipment each interface item applies to, read from the mechanical schedule. */
export function affectedEquipment(item: string, equipment: Equipment[]): Equipment[] {
  if (item === 'Disconnect switches') return equipment.filter((e) => e.disconnect === 'separate');
  if (item === 'Variable frequency drives') return equipment.filter((e) => /\bVFDs?\b|variable frequency/i.test(e.remarks));
  return [];
}

export interface Rfi {
  number: string;
  /** Stable key for what the RFI is about, so a scope letter or addendum can point at it. */
  key: string;
  subject: string;
  references: string[];
  question: string;
  proposal: string;
  /** What the bidder should do while waiting for an answer. */
  bidNote: string;
}

function refs(sources: { document: string; location: string }[]): string[] {
  return [...new Set(sources.map((s) => `${s.document}, ${s.location}`))];
}

function findingRfi(f: Finding): Omit<Rfi, 'number'> | null {
  const references = refs(f.evidence);
  const key = findingKey(f);
  switch (f.code) {
    case 'voltage_mismatch':
    case 'phase_mismatch':
      return {
        key,
        subject: `${f.tag}: electrical characteristics do not match its circuit`,
        references,
        question: `${f.detail} Which is correct: the equipment schedule or the panel schedule?`,
        proposal: `Confirm the scheduled unit voltage and phase, and revise the other schedule to match.`,
        bidNote: `Bid the unit as scheduled on the mechanical drawings and qualify the electrical feed pending the answer.`,
      };
    case 'breaker_exceeds_mocp':
      return {
        key,
        subject: `${f.tag}: breaker exceeds nameplate MOCP`,
        references,
        question: `${f.detail} Please confirm the breaker size.`,
        proposal: `Reduce the breaker to the scheduled MOCP, or confirm a different unit with a higher MOCP.`,
        bidNote: `Carry a breaker sized to the scheduled MOCP.`,
      };
    case 'breaker_below_mca':
      return {
        key,
        subject: `${f.tag}: breaker smaller than nameplate MCA`,
        references,
        question: `${f.detail} Please confirm the breaker size.`,
        proposal: `Increase the breaker to between the scheduled MCA and MOCP.`,
        bidNote: `Carry a breaker between the scheduled MCA and MOCP.`,
      };
    case 'conductor_undersized':
      return {
        key,
        subject: `${f.tag}: branch circuit conductors smaller than MCA`,
        references,
        question: `${f.detail} Please confirm the conductor size.`,
        proposal: `Upsize the conductors to carry at least the MCA.`,
        bidNote: `Carry the upsized conductors.`,
      };
    case 'unfed_equipment':
      return {
        key,
        subject: `${f.tag}: no power shown`,
        references,
        question: `${f.detail} Please identify the panel and circuit, or confirm the unit is deleted.`,
        proposal: `Add a branch circuit sized to the scheduled MCA and MOCP.`,
        bidNote: `Carry a branch circuit and qualify the panel location.`,
      };
    case 'orphan_circuit':
      return {
        key,
        subject: `${f.tag}: circuit for equipment not on the mechanical schedule`,
        references,
        question: `${f.detail} Is this circuit still required?`,
        proposal: `Delete the circuit if the equipment was removed.`,
        bidNote: `Carry the circuit as shown and note it as a potential deduct.`,
      };
    case 'shared_breaker_exceeds_mocp':
      return {
        key,
        subject: `Shared breakers above the units' nameplate MOCP: confirm the manufacturer allows it`,
        references,
        question: `${f.detail} Please confirm.`,
        proposal: `Provide the manufacturer's grouping allowance, reduce the breaker, or add individual overcurrent protection at each unit.`,
        bidNote: `Carry the circuit as drawn and qualify individual protection as an add if required.`,
      };
    case 'possible_match':
      return {
        key,
        subject: `${f.tag}: circuit not identified on the panel schedules`,
        references,
        question: `${f.title}. Please confirm the circuit serving ${f.tag} and label it with the equipment tag.`,
        proposal: `Add the equipment tag to the panel schedule description.`,
        bidNote: `Carry the circuit shown; qualify if it turns out to serve other equipment.`,
      };
    default:
      return null;
  }
}

function joinRoles(roles: string[]): string {
  return roles.length <= 1 ? (roles[0] ?? '') : `${roles.slice(0, -1).join(', ')} and ${roles.at(-1)}`;
}

/** One RFI for each item and kind of disagreement, covering every role it affects. */
function cellRfi(cells: ResponsibilityCell[], equipment: Equipment[]): Omit<Rfi, 'number'> {
  const cell = cells[0]!;
  const roles = joinRoles(cells.map((c) => c.role));
  const affected = affectedEquipment(cell.item, equipment);
  const scope = affected.length > 0 ? ` This affects ${affected.length} scheduled units: ${affected.map((e) => e.tag).join(', ')}.` : '';
  const sources = [...new Map(cells.flatMap((c) => c.claims).map((c) => [c.source.text, c.source])).values()];
  const quotes = sources.map((s) => `${s.document} (${s.location}): “${s.text}”`).join(' ');
  if (sources.length === 0) {
    // A role no document names anyone for: the cell's summary already cites where the item is required.
    return {
      key: scopeKey(cell.item, cell.status),
      subject: `${cell.item}: no trade named to ${roles} (candidate RFI)`,
      references: [],
      question: `${cell.summary.replace(/^Candidate RFI: /, '')}${scope} Please confirm which trade ${roles}s ${cell.item.toLowerCase()}.`,
      proposal: `Name the responsible trade in a general note or the specifications.`,
      bidNote: `Assume nobody else carries it: either include it and say so, or exclude it in writing.`,
    };
  }
  return {
    key: scopeKey(cell.item, cell.status),
    subject: `${cell.item}: ${cell.status === 'overlap' ? 'assigned to two divisions' : cell.status === 'ambiguous' ? 'ambiguous, both trades may price it' : cell.status === 'gap' ? 'not assigned to any division' : 'conflicting responsibility'} (${roles})`,
    references: refs(sources),
    question: `${cell.status === 'ambiguous' ? cell.summary.replace(/^Candidate RFI\. /, '') : `The documents disagree on who will ${roles} ${cell.item.toLowerCase()}.`} ${quotes}${scope} Please confirm which trade carries this scope.`,
    proposal: `Revise one section so both read the same, for example by adding the item to a responsibility matrix in Section 23 05 00 and Section 26 05 00.`,
    bidNote:
      cell.status === 'overlap' || cell.status === 'ambiguous'
        ? `Coordinate with the other trade so the scope is carried once; qualify your bid if you exclude it.`
        : `Assume nobody else carries it: either include it and say so, or exclude it in writing.`,
  };
}

/** A sentence that names an item but no division: ask, citing what the other sections say. */
function unclearRfi(u: UnclearSentence, cells: ResponsibilityCell[]): Omit<Rfi, 'number'> {
  const others = cells.filter((c) => c.item === u.item);
  const byWho = new Map<string, string[]>();
  for (const x of others.flatMap((c) => c.claims)) {
    const who = `${x.source.document} assigns|${x.party === 'others' ? 'others' : `Division ${x.party}`}`;
    byWho.set(who, [...new Set([...(byWho.get(who) ?? []), x.role])]);
  }
  const said = [...byWho].map(([k, roles]) => k.replace('|', ` ${joinRoles(roles)} to `));
  return {
    key: unclearRfiKey(u),
    subject: `${u.item}: ${u.source.document} doesn't say who carries it`,
    references: refs([u.source, ...others.flatMap((c) => c.claims.map((x) => x.source))]),
    question: `${u.source.document} (${u.source.location}) says: “${u.source.text}” It doesn't say which division furnishes, installs and wires ${u.item.toLowerCase()}.${said.length ? ` Elsewhere, ${said.join('; ')}.` : ''} Please confirm.`,
    proposal: `State the responsible division in ${u.source.document}, matching the other sections.`,
    bidNote: `Bid it per the section that assigns it, and say so in your scope letter.`,
  };
}

/** One pre-bid RFI per actionable finding, responsibility disagreement and unclear sentence, numbered in order. */
export function draftRfis(
  findings: Finding[],
  cells: ResponsibilityCell[],
  equipment: Equipment[],
  unclear: UnclearSentence[] = [],
  undefinedParties: UndefinedParty[] = [],
  questions: NoteQuestion[] = [],
  cross: CrossFinding[] = [],
): Rfi[] {
  const disputed = new Map<string, ResponsibilityCell[]>();
  for (const c of cells) {
    if (c.status !== 'gap' && c.status !== 'overlap' && c.status !== 'ambiguous' && c.status !== 'conflict') continue;
    if (c.severity === 'info') continue;
    const key = `${c.item}\u0000${c.status}`;
    disputed.set(key, [...(disputed.get(key) ?? []), c]);
  }
  const drafts = [
    ...[...disputed.values()].map((group) => cellRfi(group, equipment)),
    ...unclear.map((u) => unclearRfi(u, cells)),
    ...undefinedParties.map((u) => ({
      key: `party:${u.name}`,
      subject: `${u.name.toLowerCase().replace(/^./, (c) => c.toUpperCase())}: named, scope not defined (candidate RFI)`,
      references: [`Sheet ${u.sheet}, p. ${u.quote.box.page}`],
      question: `Sheet ${u.sheet} says: “${u.sentence}” No other note or schedule in the set says what the ${u.name.toLowerCase()} furnishes, installs or wires${u.items.length ? `, including ${u.items.join(', ').toLowerCase()}` : ''}.${(u.support ?? []).map((x) => ` The ${x.where} shows “${x.text}”.`).join('')} Please confirm the ${u.name.toLowerCase()}'s scope and whether it is part of this contract.`,
      proposal: `Define the ${u.name.toLowerCase()}'s scope, or state that it is by others under a separate contract.`,
      bidNote: `Exclude work by the ${u.name.toLowerCase()} in writing unless the answer puts it in your scope.`,
    })),
    ...questions
      .filter((q) => q.severity !== 'info')
      .map((q) => ({
        key: q.key,
        subject: q.subject,
        references: [...new Set(q.quotes.map((x) => `Sheet ${x.where}, p. ${x.box.page}`))],
        question: `${q.detail} ${q.quotes.map((x) => `${x.where}: “${x.text}”`).join(' ')}`,
        proposal: q.kind === 'confirm' ? 'State in a note whether it is included, and which trade carries it.' : 'Name the party that engages and pays for it.',
        bidNote: q.kind === 'confirm' ? 'Qualify your bid on whether it is included.' : 'Exclude it in writing unless the answer puts it in your scope.',
      })),
    ...findings.filter((f) => f.severity !== 'info').map(findingRfi),
    ...cross
      .filter((f) => f.severity !== 'info')
      .map((f) => ({
        key: `cross:${f.code}:${f.tags.join(',') || f.id}`,
        subject: `${f.title} (candidate RFI)`,
        references: [...new Set(f.values.map((v) => `Sheet ${v.sheet}${v.box ? `, p. ${v.box.page}` : ''}`))],
        question: `${f.detail}${f.quotes.map((x) => ` ${x.where}: “${x.text}”`).join('')}`,
        proposal: 'Revise the documents so they agree.',
        bidNote: 'Price per the panel schedule and qualify the difference.',
      })),
  ].filter((r): r is Omit<Rfi, 'number'> => r !== null);
  return drafts.map((r, i) => ({ number: `RFI-${String(i + 1).padStart(3, '0')}`, ...r }));
}

export function rfiText(r: Rfi, project: string): string {
  return [
    `${r.number}: ${r.subject}`,
    `Project: ${project}`,
    '',
    'References:',
    ...r.references.map((x) => `  - ${x}`),
    '',
    `Question: ${r.question}`,
    '',
    `Proposed resolution: ${r.proposal}`,
  ].join('\n');
}
