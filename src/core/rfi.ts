import { canonicalTag } from './schedules.ts';
import type { ConnectionRow, CrossFinding } from './threeDocs.ts';
import type { Circuit, Equipment, Finding, NoteQuestion, ResponsibilityCell, ResponsibilityStatus, SheetText, UndefinedParty, UnclearSentence } from './types.ts';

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
  /** 1: changes what is bought or priced; 2: responsibility; 3: bookkeeping. */
  tier: Tier;
  /** What is at stake for the bidder, in plain words. */
  stake: string;
  /** Unit tags the RFI is about, when it is about units. */
  tags?: string[];
  /** Panel circuits it is about ("AC1A 1-3-5"). */
  circuits?: string[];
  /** Phrases and values on the sheets the RFI rests on, with boxes. More are added from row boxes when the set was read from PDFs. */
  cites: SheetText[];
}

function refs(sources: { document: string; location: string }[]): string[] {
  return [...new Set(sources.map((s) => `${s.document}, ${s.location}`))];
}

type Base = Pick<Rfi, 'key' | 'subject' | 'references' | 'question' | 'proposal' | 'bidNote'>;

function findingRfi(f: Finding): Base | null {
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
    case 'reused_branch_circuit':
      return {
        key,
        subject: f.title,
        references: [...new Set([...references, ...(f.quotes ?? []).map((q) => `Sheet ${q.sheet}, p. ${q.box.page}`)])],
        question: f.detail,
        proposal: `State the existing branch-circuit conductor sizes, or show new conductors where the existing ones are not adequate.`,
        bidNote: `Qualify the bid: existing branch conductors are assumed adequate unless the answer says otherwise.`,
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
function cellRfi(cells: ResponsibilityCell[], equipment: Equipment[]): Base {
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
    subject: `${cell.item}: ${cell.status === 'overlap' ? 'assigned to two divisions' : cell.status === 'ambiguous' ? 'ambiguous, both trades may price it' : cell.status === 'gap' ? 'not assigned to any division' : 'conflicting responsibility'} (${roles})${(() => { const m = cells.map((c) => /^The ([\d,]+ CFM) note may apply to (\S+):/.exec(c.why ?? '')).find(Boolean); return m ? `; the ${m[1]} note may apply to ${m[2]}` : ''; })()}`,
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
function unclearRfi(u: UnclearSentence, cells: ResponsibilityCell[]): Base {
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

/** Where an RFI sits in the list: 1 changes what is bought or priced, 2 responsibility, 3 bookkeeping. */
export type Tier = 1 | 2 | 3;

interface Draft extends Omit<Rfi, 'number' | 'stake'> {
  /** Identity tags: drafts about the same unit (or the same unit under two tags) are one issue. */
  link: string[];
  /** Order within the tier: lower comes first. */
  rank: number;
  /** Merge key other than a tag: "unit:CU-D" for chassis of one unit, "item:Duct smoke detectors" for one responsibility item. */
  group?: string;
  /** What it means for the bidder, in plain words. */
  stakeKind: keyof typeof STAKE;
}

const STAKE = {
  equipment: 'The mechanical and electrical sheets describe the equipment differently, so the breaker, wire or unit you price may not be what gets installed.',
  twoTags: 'One unit appears under two tags, so a circuit could be priced twice or missed.',
  missing: 'A unit may have no circuit priced, or a circuit may be priced for a unit that is not there.',
  untagged: "The unit's feed is not tagged, so whether its circuit and wiring are in your scope is unclear.",
  protection: 'If the existing wiring is not adequate for the new loads, new conductors may be needed, and nobody has priced them.',
  ambiguous: 'Both trades may price the same work, or each may assume the other did.',
  gap: 'Nobody may price this work.',
  party: 'Work for a trade with no defined scope can fall on whoever is nearest, unpriced.',
  notAssigned: 'Nobody may carry the cost.',
  confirm: 'If it is not in the electrical scope as written, nobody may have priced it.',
  bookkeeping: 'Bookkeeping: the field and the commissioning agent need one tag per unit.',
  chassis: 'The electrical design and the equipment schedule may describe different units, so confirm which unit is being purchased before ordering it and sizing its circuits.',
} as const;

/** Within tier 1: equipment data first, then missing or mislabelled circuits, then protection questions. */
const FINDING_RANK: Partial<Record<Finding['code'], [number, keyof typeof STAKE]>> = {
  breaker_exceeds_mocp: [0, 'equipment'],
  voltage_mismatch: [0, 'equipment'],
  phase_mismatch: [0, 'equipment'],
  conductor_undersized: [1, 'equipment'],
  unfed_equipment: [2, 'missing'],
  orphan_circuit: [2, 'missing'],
  possible_match: [3, 'untagged'],
  breaker_below_mca: [4, 'equipment'],
  shared_breaker_exceeds_mocp: [5, 'protection'],
  reused_branch_circuit: [5, 'protection'],
};
const CROSS_RANK: Record<CrossFinding['code'], [number, keyof typeof STAKE]> = {
  mechanical_vs_connection: [0, 'equipment'],
  connection_vs_panel: [1, 'equipment'],
  conductor_undersized: [1, 'equipment'],
  not_on_schedule: [2, 'missing'],
  circuit_mismatch: [2, 'missing'],
  conductor_basis: [9, 'equipment'],
};
const IDENTITY: Finding['code'][] = ['breaker_exceeds_mocp', 'voltage_mismatch', 'phase_mismatch', 'conductor_undersized', 'unfed_equipment', 'orphan_circuit', 'possible_match', 'breaker_below_mca', 'tag_variant'];

/**
 * Pre-bid RFIs: one per underlying issue, ranked. Findings that describe the
 * same unit across M, E and panel sheets (or one unit under two tags) become
 * one RFI carrying all the evidence. Order: what changes what is bought or
 * priced, then responsibility, then bookkeeping.
 */
export function draftRfis(
  findings: Finding[],
  cells: ResponsibilityCell[],
  equipment: Equipment[],
  unclear: UnclearSentence[] = [],
  undefinedParties: UndefinedParty[] = [],
  questions: NoteQuestion[] = [],
  cross: CrossFinding[] = [],
  ctx: { connections?: ConnectionRow[]; circuits?: Circuit[] } = {},
): Rfi[] {
  // Chassis of one unit ("CU-D1", "CU-D2" are chassis 1 and 2 of CU-D): their equipment data is one issue.
  const baseOf = (tag: string) => /^Chassis \d+ of (\S+)/.exec(equipment.find((e) => canonicalTag(e.tag) === canonicalTag(tag))?.remarks ?? '')?.[1] ?? null;
  const DATA = new Set(['breaker_exceeds_mocp', 'voltage_mismatch', 'phase_mismatch', 'mechanical_vs_connection']);
  const unitGroup = (code: string, tags: string[]) => (DATA.has(code) && tags.length === 1 && baseOf(tags[0]!) ? `unit:${baseOf(tags[0]!)}` : undefined);
  const disputed = new Map<string, ResponsibilityCell[]>();
  for (const c of cells) {
    if (c.status !== 'gap' && c.status !== 'overlap' && c.status !== 'ambiguous' && c.status !== 'conflict') continue;
    if (c.severity === 'info') continue;
    const key = `${c.item}\u0000${c.status}`;
    disputed.set(key, [...(disputed.get(key) ?? []), c]);
  }
  const drafts: Draft[] = [];
  for (const group of disputed.values()) {
    const d = cellRfi(group, equipment);
    const ev = group.flatMap((c) => c.evidence ?? []);
    const claimQuotes = group.flatMap((c) => c.claims.flatMap((x) => (x.at ? [{ ...x.at.quotes.find((q) => q.label === 'sentence')!, sheet: x.at.sheet, where: `${x.at.sheet}${/note (\S+)/.exec(x.source.location) ? ` note ${/note (\S+)/.exec(x.source.location)![1]}` : ''}`, doc: x.at.doc }] : [])));
    drafts.push({
      ...d,
      question: ev.length ? `${d.question} ${group.find((c) => c.why)?.why ?? ''} ${ev.map((x) => `${x.where}: “${x.text}”`).join(' ')}` : d.question,
      references: [...new Set([...d.references, ...ev.map((x) => `Sheet ${x.where}, p. ${x.box.page}`)])],
      cites: [...claimQuotes, ...ev],
      tier: 2,
      link: [],
      rank: 0,
      group: `item:${group[0]!.item}`,
      stakeKind: group[0]!.status === 'gap' ? 'gap' : 'ambiguous',
    });
  }
  for (const u of unclear) drafts.push({ ...unclearRfi(u, cells), cites: [], tier: 2, link: [], rank: 1, stakeKind: 'gap' });
  for (const u of undefinedParties) {
    drafts.push({
      key: `party:${u.name}`,
      subject: `${u.name.toLowerCase().replace(/^./, (c) => c.toUpperCase())}: named, scope not defined (candidate RFI)`,
      references: [`Sheet ${u.sheet}, p. ${u.quote.box.page}`, ...(u.support ?? []).map((x) => `Sheet ${x.where}, p. ${x.box.page}`)],
      question: `Sheet ${u.sheet} says: “${u.sentence}” No other note or schedule in the set says what the ${u.name.toLowerCase()} furnishes, installs or wires${u.items.length ? `, including ${u.items.join(', ').toLowerCase()}` : ''}.${(u.support ?? []).map((x) => ` The ${x.where} shows “${x.text}”.`).join('')} Please confirm the ${u.name.toLowerCase()}'s scope and whether it is part of this contract.`,
      proposal: `Define the ${u.name.toLowerCase()}'s scope, or state that it is by others under a separate contract.`,
      bidNote: `Exclude work by the ${u.name.toLowerCase()} in writing unless the answer puts it in your scope.`,
      cites: [{ text: u.quote.text, box: u.quote.box, sheet: u.sheet, where: u.sheet }, ...(u.support ?? [])],
      tier: 2,
      link: [],
      rank: 2,
      group: u.items[0] && disputed.has(`${u.items[0]}\u0000ambiguous`) ? `item:${u.items[0]}` : undefined,
      stakeKind: 'party',
    });
  }
  for (const q of questions.filter((x) => x.severity !== 'info')) {
    drafts.push({
      key: q.key,
      subject: q.subject,
      references: [...new Set(q.quotes.map((x) => `Sheet ${x.where}, p. ${x.box.page}`))],
      question: `${q.detail} ${q.quotes.map((x) => `${x.where}: “${x.text}”`).join(' ')}`,
      proposal: q.kind === 'confirm' ? 'State in a note whether it is included, and which trade carries it.' : 'Name the party that engages and pays for it.',
      bidNote: q.kind === 'confirm' ? 'Qualify your bid on whether it is included.' : 'Exclude it in writing unless the answer puts it in your scope.',
      cites: q.quotes,
      tier: 2,
      link: [],
      rank: 3,
      stakeKind: q.kind === 'confirm' ? 'confirm' : 'notAssigned',
    });
  }
  for (const f of findings) {
    if (f.severity === 'info' && f.code !== 'tag_variant') continue;
    const d = f.code === 'tag_variant'
      ? { key: findingKey(f), subject: `${f.tag}: tag written differently on the panel schedule`, references: refs(f.evidence), question: `${f.title}. ${f.detail} Please confirm the tag and correct the schedule.`, proposal: 'Use one tag on every schedule.', bidNote: 'No price effect.' }
      : findingRfi(f);
    if (!d) continue;
    const [rank, stakeKind] = f.code === 'tag_variant' ? [0, 'bookkeeping' as const] : (FINDING_RANK[f.code] ?? [6, 'equipment' as const]);
    drafts.push({
      ...d,
      cites: f.quotes ?? [],
      tags: IDENTITY.includes(f.code) ? [f.tag, ...(f.related ?? [])] : [],
      circuits: f.circuits,
      tier: f.code === 'tag_variant' ? 3 : 1,
      link: IDENTITY.includes(f.code) ? [f.tag, ...(f.related ?? [])] : [],
      rank: rank + (f.severity === 'must-fix' ? 0 : 0.5),
      group: unitGroup(f.code, [f.tag]),
      stakeKind,
    });
  }
  for (const f of cross.filter((x) => x.severity !== 'info')) {
    const [rank, stakeKind] = CROSS_RANK[f.code];
    drafts.push({
      key: `cross:${f.code}:${f.tags.join(',') || f.id}`,
      subject: `${f.title} (candidate RFI)`,
      references: [...new Set(f.values.map((v) => `Sheet ${v.sheet}${v.box ? `, p. ${v.box.page}` : ''}`))],
      question: `${f.detail}${f.quotes.map((x) => ` ${x.where}: “${x.text}”`).join('')}`,
      proposal: 'Revise the documents so they agree.',
      bidNote: 'Price per the panel schedule and qualify the difference.',
      cites: [...f.values.filter((v) => v.box).map((v) => ({ text: `${v.what} ${v.value}`, box: v.box!, sheet: v.sheet, where: `${v.sheet} ${v.what}`, doc: v.doc })), ...f.quotes],
      tags: f.tags,
      tier: 1,
      link: f.tags,
      rank: rank + 0.5,
      group: unitGroup(f.code, f.tags),
      stakeKind,
    });
  }

  // One issue, one RFI: join drafts that share an identity tag.
  const parent = drafts.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i]!)));
  const owner = new Map<string, number>();
  drafts.forEach((d, i) => {
    for (const k of d.group ? [d.group] : d.link.map(canonicalTag)) {
      const j = owner.get(k);
      if (j === undefined) owner.set(k, i);
      else parent[find(i)] = find(j);
    }
  });
  const groups = new Map<number, Draft[]>();
  drafts.forEach((d, i) => groups.set(find(i), [...(groups.get(find(i)) ?? []), d]));
  const merged = [...groups.values()].map((g): Draft => {
    if (g.length === 1) return g[0]!;
    g.sort((a, b) => a.rank - b.rank);
    const head = g[0]!;
    if (head.group?.startsWith('unit:')) return chassisIssue(head.group.slice(5), g);
    if (head.group?.startsWith('item:')) {
      const party = g.find((d) => d.key.startsWith('party:'));
      return {
        ...head,
        key: head.group,
        subject: `${head.subject}${party ? `; ${party.subject.replace(/: named, scope not defined \(candidate RFI\)$/, '').toLowerCase()} named, scope not defined` : ''}`,
        references: [...new Set(g.flatMap((d) => d.references))],
        question: g.map((d) => d.question).join('\n\n'),
        cites: g.flatMap((d) => d.cites),
      };
    }
    const tags = [...new Set(g.flatMap((d) => d.link.map(canonicalTag)))];
    const twoTags = tags.length > 1 && g.some((d) => /no power shown|not on the mechanical|not on E|labels without/.test(d.subject));
    const sheets = [...new Set(g.flatMap((d) => d.references.flatMap((r) => r.match(/\b[A-Z]{1,2}\d\.\d{2}\b/g) ?? [])))];
    // Name the issue after the coordination finding when there is one; the cross-check findings add evidence.
    const named = g.find((d) => !d.key.startsWith('cross:')) ?? head;
    return {
      key: `issue:${tags.join('+')}`,
      subject: `${tags.join(' / ')}: ${twoTags ? `likely one unit under ${tags.length} tags` : named.subject.replace(/^[^:]+:\s*/, '').replace(/ \(candidate RFI\)$/, '')} (${g.length} findings across ${sheets.join(', ')})`,
      references: [...new Set(g.flatMap((d) => d.references))],
      question: `One issue, seen ${g.length} ways:\n${g.map((d) => `- ${d.question}`).join('\n')}`,
      proposal: head.proposal,
      bidNote: head.bidNote,
      cites: g.flatMap((d) => d.cites),
      tags,
      circuits: [...new Set(g.flatMap((d) => d.circuits ?? []))],
      tier: Math.min(...g.map((d) => d.tier)) as Tier,
      link: tags,
      rank: Math.min(...g.map((d) => d.rank)) - (g.length > 1 ? 0.01 * g.length : 0),
      stakeKind: twoTags ? 'twoTags' : named.stakeKind,
    };
  });
  /** One RFI for a unit whose chassis disagree between sheets: each chassis's MCA/MOCP on both sheets, and the panel breakers. */
  function chassisIssue(base: string, g: Draft[]): Draft {
    const chassis = equipment.filter((e) => baseOf(e.tag) === base);
    const sheetsSay = g.map((d) => /: (\S+) and (\S+) disagree/.exec(d.subject)).find(Boolean);
    const [m, e] = sheetsSay ? [sheetsSay[1]!, sheetsSay[2]!] : ['the mechanical schedule', 'the connection schedule'];
    const differing = new Set(g.flatMap((d) => d.tags ?? []).map(canonicalTag));
    const which = chassis.length > 0 && chassis.every((c) => differing.has(canonicalTag(c.tag))) ? (chassis.length === 2 ? 'both chassis' : `all ${chassis.length} chassis`) : `chassis ${[...differing].join(', ')}`;
    const lines = chassis.map((c) => {
      const r = ctx.connections?.find((x) => canonicalTag(x.tag) === canonicalTag(c.tag));
      const k = ctx.circuits?.find((x) => x.tags.some((t) => canonicalTag(t) === canonicalTag(c.tag)));
      return `${c.tag}: ${m} MCA ${c.mca ?? '—'} A / MOCP ${c.mocp ?? '—'} A; ${e} MCA ${r?.mca ?? '—'} A / MOCP ${r?.mocp ?? '—'} A; ${k ? `${k.sheet} ${k.panel} circuit ${k.circuit}: ${k.breaker} A breaker` : 'no panel circuit'}.`;
    });
    return {
      key: `issue:unit:${base}`,
      subject: `${base} electrical data differs between ${m} and ${e} (${which})`,
      references: [...new Set(g.flatMap((d) => d.references))],
      question: `${lines.join(' ')} ${m} and ${e} give different electrical data for ${base}. Please confirm which unit is being purchased, and its MCA and MOCP, so the circuits can be sized to it.\n${g.map((d) => `- ${d.question}`).join('\n')}`,
      proposal: `Revise ${m} or ${e} so both describe the unit being purchased, and size the breakers to it.`,
      bidNote: `Confirm the unit before ordering it or pricing its circuits.`,
      cites: g.flatMap((d) => d.cites),
      tags: chassis.map((c) => c.tag),
      tier: 1,
      link: chassis.map((c) => c.tag),
      rank: Math.min(...g.map((d) => d.rank)) - 0.05,
      stakeKind: 'chassis',
    };
  }

  merged.sort((a, b) => a.tier - b.tier || a.rank - b.rank);
  return merged.map((d, i) => {
    const r: Rfi = { key: d.key, subject: d.subject, references: d.references, question: d.question, proposal: d.proposal, bidNote: d.bidNote, tier: d.tier, stake: STAKE[d.stakeKind], cites: d.cites, number: `RFI-${String(i + 1).padStart(3, '0')}` };
    if (d.tags?.length) r.tags = d.tags;
    if (d.circuits?.length) r.circuits = d.circuits;
    return r;
  });
}

/** The five highest-ranked RFIs, always including the top responsibility question next to the schedule findings. Bookkeeping never leads. */
export function topRfis(rfis: Rfi[]): Rfi[] {
  const ranked = rfis.filter((r) => r.tier < 3);
  const top = ranked.slice(0, 5);
  const firstResponsibility = ranked.find((r) => r.tier === 2);
  if (firstResponsibility && !top.includes(firstResponsibility)) top.splice(4, 1, firstResponsibility);
  return top;
}

/** One place on each document an RFI cites: the first box per sheet. */
export function citedSheets(r: Rfi): SheetText[] {
  const seen = new Set<string>();
  return r.cites.filter((c) => !seen.has(c.sheet) && seen.add(c.sheet));
}

/** Everything an RFI cites on the same page as `at`: the cells and phrases to box, and the rows they sit in. */
export function citesOnPage(r: Rfi, at: SheetText): SheetText[] {
  return r.cites.filter((c) => c.sheet === at.sheet && c.box.page === at.box.page && (c.doc ?? 0) === (at.doc ?? 0));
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
