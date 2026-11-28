import type { Division, ResponsibilityCell, ResponsibilityClaim, ResponsibilityStatus, Role, UnclearSentence } from './types.ts';

/**
 * Read who furnishes, installs and wires each piece of mechanical–electrical
 * interface scope from the spec book, and find where sections disagree.
 *
 * A typical gap: Section 23 05 13 says disconnects are "furnished and
 * installed by Division 26", Section 26 28 16 says "under Division 23". Each
 * trade reads its own section and leaves the disconnects out of its bid.
 */

export interface SpecSentence {
  section: string;
  sectionTitle: string;
  sectionDivision: Division;
  page: string;
  paragraph: string;
  text: string;
}

/** Interface items that are routinely split between divisions. */
export const ITEMS: { item: string; pattern: RegExp }[] = [
  { item: 'Disconnect switches', pattern: /\bdisconnect(?:ing)?\s+(?:switch(?:es)?|means)\b/i },
  { item: 'Motor starters', pattern: /\bmotor\s+starters?\b/i },
  { item: 'Variable frequency drives', pattern: /\bvariable[\s-]frequency\s+(?:drives?|motor\s+controllers?)\b|\bVFDs?\b/i },
  { item: 'Control wiring', pattern: /\bcontrol\s+wiring\b/i },
  { item: 'Power to control panels', pattern: /\bpower\s+to\s+(?:building\s+automation\s+)?control\s+panels\b/i },
  { item: 'Duct smoke detectors', pattern: /\bduct(?:[\s-]mounted)?\s+smoke\s+detectors?\b/i },
  // Real spec language: "Controlled Equipment Power Wiring shall be furnished and installed under Division 26."
  { item: 'Power wiring to controlled equipment', pattern: /\b(?:controlled\s+)?equipment\s+power\s+wiring\b|\bpower\s+wiring\s+(?:to|for)\s+(?:controlled\s+|mechanical\s+)?equipment\b/i },
];

const ROLE_WORDS: Record<string, Role[]> = {
  furnished: ['furnish'],
  supplied: ['furnish'],
  provided: ['furnish', 'install'],
  installed: ['install'],
  mounted: ['install'],
  wired: ['wire'],
  connected: ['wire'],
};

const VERB = '(?:furnished|supplied|provided|installed|mounted|wired|connected)';
const PARTY = '(this\\s+(?:Division|Section)|Division\\s+(\\d{2})|the\\s+(mechanical|electrical|controls|plumbing|fire\\s+alarm)\\s+contractor|others)';
/** "furnished, installed and wired [to the fire alarm system] by Division 26" */
const CLAIM = new RegExp(`(${VERB}(?:\\s*,\\s*${VERB})*(?:,?\\s+and\\s+${VERB})?)((?:\\s+[\\w-]+){0,6}?)\\s+(?:by|under)\\s+${PARTY}`, 'gi');

const CONTRACTOR: Record<string, Division> = {
  mechanical: '23',
  controls: '23',
  plumbing: '22',
  electrical: '26',
  'fire alarm': '28',
};

function asDivision(d: string): Division {
  return (['22', '23', '26', '27', '28'] as readonly string[]).includes(d) ? (d as Division) : 'others';
}

/**
 * Text copied or extracted from a PDF breaks paragraphs at the line width.
 * Rejoin a line onto the one before unless it starts something new: a page
 * marker, a SECTION or PART heading, an article ("1.3 COORDINATION") or a
 * paragraph ("A.", "2.").
 */
function unwrap(text: string): string[] {
  const out: string[] = [];
  const starts = /^(-{2,}\s*page\b|SECTION\s+\d|PART\s+\d|\d+\.\d+\s+[A-Z]|([A-Z]|\d{1,2})\.\s)/i;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) {
      out.push('');
      continue;
    }
    const prev = out.at(-1);
    if (prev && !starts.test(line) && !/^-{2,}\s*page\b/i.test(prev) && !/^(SECTION|PART)\s/i.test(prev) && !/^\d+\.\d+\s+[A-Z\s/&,-]+$/.test(prev)) {
      out[out.length - 1] = `${prev} ${line}`;
    } else {
      out.push(line);
    }
  }
  return out.map((l) => l.trim());
}

/** Split spec text into sentences tagged with section, page and paragraph. Pages are marked "--- page 412 ---". */
export function readSpecs(text: string): SpecSentence[] {
  const out: SpecSentence[] = [];
  let page = '';
  let section = '';
  let title = '';
  let article = '';
  for (const line of unwrap(text)) {
    if (!line) continue;
    const pageMark = /^-{2,}\s*page\s+(\S+)\s*-{2,}$/i.exec(line);
    if (pageMark) {
      page = pageMark[1]!;
      continue;
    }
    const sec = /^SECTION\s+(\d{2})\s?(\d{2})\s?(\d{2})\s*[-–—]\s*(.+)$/i.exec(line);
    if (sec) {
      section = `${sec[1]} ${sec[2]} ${sec[3]}`;
      title = sec[4]!.trim();
      article = '';
      continue;
    }
    const art = /^(\d+\.\d+)\s+[A-Z][A-Z\s/&,-]+$/.exec(line);
    if (art) {
      article = art[1]!;
      continue;
    }
    if (/^PART\s+\d/i.test(line)) continue;
    const para = /^([A-Z]|\d{1,2})\.\s+(.+)$/.exec(line);
    const paragraph = para ? `${article ? `${article} ` : ''}${para[1]}` : article;
    const body = para ? para[2]! : line;
    if (!section) continue;
    for (const s of body.split(/(?<=\.)\s+(?=[A-Z])/)) {
      out.push({ section, sectionTitle: title, sectionDivision: asDivision(section.slice(0, 2)), page, paragraph, text: s.trim() });
    }
  }
  return out;
}

const KEEP_UPPER = new Set(['HVAC', 'VFD', 'DDC', 'BAS', 'MEP', 'NEMA']);
const SMALL = new Set(['and', 'or', 'for', 'of', 'the', 'to', 'in', 'a']);

/** "ENCLOSED SWITCHES AND CIRCUIT BREAKERS" → "Enclosed Switches and Circuit Breakers", keeping HVAC and similar. */
export function titleCase(title: string): string {
  return title
    .split(/\s+/)
    .map((w, i) => {
      if (KEEP_UPPER.has(w.toUpperCase())) return w.toUpperCase();
      const lower = w.toLowerCase();
      if (i > 0 && SMALL.has(lower)) return lower;
      return lower.replace(/^[a-z]/, (c) => c.toUpperCase());
    })
    .join(' ');
}

function partyOf(match: RegExpExecArray, own: Division): Division {
  const whole = match[3]!.toLowerCase();
  if (whole.startsWith('this')) return own;
  if (match[4]) return asDivision(match[4]);
  if (match[5]) return CONTRACTOR[match[5].toLowerCase().replace(/\s+/g, ' ')] ?? 'others';
  return 'others';
}

export interface SpecReading {
  claims: ResponsibilityClaim[];
  unclear: UnclearSentence[];
}

/** Every responsibility claim in the spec text, plus sentences that name an item but don't say who carries it. */
export function extractResponsibilities(sentences: SpecSentence[]): SpecReading {
  const claims: ResponsibilityClaim[] = [];
  const unclear: UnclearSentence[] = [];
  for (const s of sentences) {
    const items = ITEMS.filter((i) => i.pattern.test(s.text)).map((i) => i.item);
    if (items.length === 0) continue;
    const source = {
      document: `Section ${s.section} ${titleCase(s.sectionTitle)}`,
      location: `p. ${s.page}${s.paragraph ? `, ${s.paragraph}` : ''}`,
      text: s.text,
    };
    const qualifier = /\b(unless\s+[^.,;]+|except\s+[^.,;]+|where\s+[^.,;]+)/i.exec(s.text)?.[1] ?? null;
    const found = [...s.text.matchAll(CLAIM)];
    if (found.length === 0) {
      // Only a sentence about who does the work is unclear: it must name a duty and a party but not say plainly who.
      // "Control wiring shall be installed separate from power wiring" names no party, so it is a product rule, not a gap.
      const duty = /\b(furnish|provid|install|connect|suppl|coordinat|responsib)/i.test(s.text);
      const party = /\b(Division\s+\d{2}|contractor|by\s+others|owner|trades?)\b/i.test(s.text);
      if (/\bshall\b/i.test(s.text) && duty && party) {
        for (const item of items) unclear.push({ item, source, section: s.section, sectionDivision: s.sectionDivision });
      }
      continue;
    }
    for (const m of found) {
      const roles = new Set<Role>();
      for (const w of m[1]!.toLowerCase().split(/[\s,]+/)) for (const r of ROLE_WORDS[w] ?? []) roles.add(r);
      const party = partyOf(m, s.sectionDivision);
      for (const item of items) {
        for (const role of roles) claims.push({ item, role, party, sectionDivision: s.sectionDivision, qualifier, phrase: m[0], source });
      }
    }
  }
  return { claims, unclear };
}

const DIV_NAME: Record<Division, string> = {
  '22': 'Division 22',
  '23': 'Division 23',
  '26': 'Division 26',
  '27': 'Division 27',
  '28': 'Division 28',
  others: 'others',
};

export const ROLE_VERB: Record<Role, string> = { furnish: 'furnish', install: 'install', wire: 'wire' };

/**
 * Combine the claims for each item and role:
 * - consistent: every section names the same party
 * - single-source: only one section addresses it
 * - gap: sections disagree and no division takes it on for itself, so no bid carries it
 * - overlap: two divisions each take it on, so it is priced twice
 * - conflict: sections disagree in some other way
 */
export function responsibilityMatrix(claims: ResponsibilityClaim[]): ResponsibilityCell[] {
  const groups = new Map<string, ResponsibilityClaim[]>();
  for (const c of claims) {
    const key = `${c.item}\u0000${c.role}`;
    groups.set(key, [...(groups.get(key) ?? []), c]);
  }
  const order = ITEMS.map((i) => i.item);
  const roles: Role[] = ['furnish', 'install', 'wire'];
  return [...groups.values()]
    .map((cs) => {
      const { item, role } = cs[0]!;
      const parties = [...new Set(cs.map((c) => c.party))];
      const sections = new Set(cs.map((c) => c.source.document));
      const accepted = [...new Set(cs.filter((c) => c.party === c.sectionDivision).map((c) => c.party))];
      let status: ResponsibilityStatus;
      let summary: string;
      const who = (d: Division) => DIV_NAME[d];
      if (parties.length === 1) {
        status = sections.size > 1 ? 'consistent' : 'single-source';
        summary =
          status === 'consistent'
            ? `Every section agrees: ${who(parties[0]!)} ${ROLE_VERB[role]}s it.`
            : `Only ${[...sections][0]} addresses who ${ROLE_VERB[role]}s it: ${who(parties[0]!)}.`;
      } else if (accepted.length === 0) {
        status = 'gap';
        summary = `Each section hands it to another trade (${cs.map((c) => `${c.source.document.replace(/^Section /, '')} says ${who(c.party)}`).join('; ')}). No division takes it on, so it is likely missing from every bid.`;
      } else if (accepted.length >= 2) {
        status = 'overlap';
        summary = `${accepted.map(who).join(' and ')} each say they ${ROLE_VERB[role]} it, so it is likely priced twice.`;
      } else {
        status = 'conflict';
        summary = `The sections name different parties: ${cs.map((c) => `${c.source.document.replace(/^Section /, '')} says ${who(c.party)}`).join('; ')}.`;
      }
      return { item, role, status, claims: cs, summary } satisfies ResponsibilityCell;
    })
    .sort((a, b) => order.indexOf(a.item) - order.indexOf(b.item) || roles.indexOf(a.role) - roles.indexOf(b.role));
}
