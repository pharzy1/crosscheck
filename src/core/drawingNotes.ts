import { sheetOf, toLines, type Word } from './pdfTables.ts';
import { ITEMS } from './specs.ts';
import type { Division, ResponsibilityCell, ResponsibilityClaim, Role, SheetQuote, UndefinedParty } from './types.ts';

/**
 * Who furnishes, installs and wires what, read from the drawings themselves:
 * general notes, sheet specifications and schedule remarks. Many bid sets
 * have no project manual; the responsibility language is on the sheets.
 *
 * Every claim quotes the sheet: the item, the role and the party are each a
 * phrase rebuilt from the PDF's own words, with its page and box. When a
 * sentence names no party ("PROVIDE DUCT SMOKE DETECTORS…" on an electrical
 * sheet), the party is taken from the sheet's own discipline and the claim
 * says so. Everything this produces is a candidate for a person to confirm.
 */

/**
 * Interface items seen in drawing notes, in display order: the spec items plus
 * two that drawings mention by name. Roles are the ones that apply: wiring and
 * power items are themselves the wiring, and a disconnect switch's wiring is
 * the branch circuit, so neither has a separate "wire" role.
 */
export const NOTE_ITEMS: { item: string; pattern: RegExp; roles: Role[] }[] = [
  ...ITEMS.map((i) => ({ ...i, roles: (/wiring|power to|disconnect/i.test(i.item) ? ['furnish', 'install'] : ['furnish', 'install', 'wire']) as Role[] })),
  { item: 'Thermostats', pattern: /\bthermostats?\b/i, roles: ['furnish', 'install', 'wire'] },
  { item: 'Motors', pattern: /\bmotors\b(?!\s+starters?)/i, roles: ['furnish', 'install', 'wire'] },
];

const TRADES: [RegExp, Division][] = [
  [/^MECHANICAL$|^CONTROLS?$|^TEMPERATURE CONTROLS?$/, '23'],
  [/^ELECTRICAL$/, '26'],
  [/^FIRE ALARM$/, '28'],
  [/^PLUMBING$/, '22'],
];

const PARTY =
  String.raw`(?:THE\s+)?(?:((?:MECHANICAL|ELECTRICAL|FIRE\s+ALARM|TEMPERATURE\s+CONTROLS?|CONTROLS?|PLUMBING|SPRINKLER|LOW\s+VOLTAGE|GENERAL)\s+CONTRACTOR)|(TRADE\s+FURNISHING\s+THE\s+DRIVEN\s+EQUIPMENT)|((?:[A-Z]+\s+){0,2}MANUFACTURER)|(OTHERS|OWNER))`;
const VERB = String.raw`(?:FURNISHED|SUPPLIED|PROVIDED|INSTALLED|INSTALLATION|MOUNTED|WIRED|CONNECTED|SET\s+IN\s+PLACE|(?:POWER\s+|CONTROL\s+)?WIRING)`;
const VERBS = String.raw`${VERB}(?:\s*,\s*${VERB})*(?:,?\s+AND\s+${VERB})?`;
const BY = String.raw`B\s?Y`; // one real remark reads "B Y" in the PDF's text layer
const PASSIVE = new RegExp(String.raw`(${VERBS})\s+${BY}\s+${PARTY}`, 'dg');
const TO_BE_BY = new RegExp(String.raw`\bTO\s+BE\s+${BY}\s+${PARTY}`, 'dg');
const SHALL = new RegExp(String.raw`${PARTY}\s+SHALL\s+(MOUNT|INSTALL|FURNISH|PROVIDE|SUPPLY|WIRE|CONNECT)(?:\s+AND\s+(MOUNT|INSTALL|FURNISH|PROVIDE|SUPPLY|WIRE|CONNECT))?\b`, 'dg');
const IMPERATIVE = /^(?:\(?[0-9A-Z]{1,2}[.)]\s*)?(PROVIDE|FURNISH\s+AND\s+INSTALL|FURNISH|INSTALL|SUPPLY)\b/d;
const UNDER_THIS_DIVISION = /\bFURNISHED\s+FOR\s+INSTALLATION\s+UNDER\s+THIS\s+DIVISION\b/d;
const THIS_SHALL_INCLUDE = /^THIS\s+SHALL\s+INCLUDE\b/;
const NAMED_TRADE = /\b(MECHANICAL|ELECTRICAL|FIRE\s+ALARM|TEMPERATURE\s+CONTROLS?|CONTROLS?|PLUMBING|SPRINKLER|LOW\s+VOLTAGE)\s+CONTRACTOR\b/dg;

function rolesOf(verbs: string): Role[] {
  const v = verbs.toUpperCase();
  const out = new Set<Role>();
  if (/FURNISH|SUPPLIED|SUPPLY/.test(v)) out.add('furnish');
  if (/PROVIDE/.test(v)) {
    out.add('furnish');
    out.add('install');
  }
  if (/INSTALL|MOUNT|SET\s+IN\s+PLACE/.test(v)) out.add('install');
  if (/WIR|CONNECT/.test(v)) out.add('wire');
  return [...out];
}

function partyOf(m: RegExpExecArray, at: number): { division: Division; label: string } {
  const trade = m[at];
  const label = (m[at] ?? m[at + 1] ?? m[at + 2] ?? m[at + 3] ?? '').replace(/\s+/g, ' ').trim();
  if (trade) {
    const name = trade.replace(/\s+CONTRACTOR$/, '').replace(/\s+/g, ' ');
    const hit = TRADES.find(([re]) => re.test(name));
    return { division: hit ? hit[1] : 'others', label };
  }
  return { division: 'others', label };
}

interface Sentence {
  page: number;
  sheet: string;
  words: Word[];
  /** Words joined by single spaces; quotes are slices of this. */
  text: string;
  /** Start offset of each word in text. */
  starts: number[];
  /** Note number or letter, when the sentence opens a numbered note ("26.", "2)"). */
  note: string | null;
  /** Index of the note it belongs to, so sentences of one note share context. */
  noteId: number;
  /** Title words of the schedule a remarks block sits under ("VARIABLE FREQUENCY DRIVE SCHEDULE"). */
  scheduleTitle: Word[] | null;
}

interface Block {
  x0: number;
  x1: number;
  bottom: number;
  words: Word[];
}

/** Group a page's words into text blocks: column-aware paragraphs, so multi-column notes read in the right order. */
function blocks(pageWords: Word[]): Block[] {
  const segs: Word[][] = [];
  for (const l of toLines(pageWords)) {
    let cur: Word[] = [];
    for (const w of l.words) {
      const p = cur.at(-1);
      if (p && w.x0 - p.x1 > (w.bottom - w.top) * 2.2) {
        segs.push(cur);
        cur = [];
      }
      cur.push(w);
    }
    if (cur.length) segs.push(cur);
  }
  segs.sort((a, b) => a[0]!.top - b[0]!.top);
  const out: Block[] = [];
  for (const s of segs) {
    const x0 = s[0]!.x0;
    const top = Math.min(...s.map((w) => w.top));
    const h = s[0]!.bottom - s[0]!.top;
    const b = out
      .filter((b) => top - b.bottom < h * 1.9 && top >= b.bottom - h * 0.6 && x0 > b.x0 - h * 2 && x0 < b.x0 + h * 6 && x0 < b.x1)
      .sort((a, c) => Math.abs(a.x0 - x0) - Math.abs(c.x0 - x0))[0];
    if (b) {
      b.words.push(...s);
      b.bottom = Math.max(b.bottom, ...s.map((w) => w.bottom));
      b.x1 = Math.max(b.x1, s.at(-1)!.x1);
    } else out.push({ x0, x1: s.at(-1)!.x1, bottom: Math.max(...s.map((w) => w.bottom)), words: [...s] });
  }
  return out;
}

const LABEL = /^\(?([0-9]{1,2}|[A-Z])[.)]$/;

/** Every sentence on every page, in reading order, with its words. */
export function noteSentences(words: Word[], pageCount: number): Sentence[] {
  const out: Sentence[] = [];
  let noteId = 0;
  for (let page = 1; page <= pageCount; page++) {
    const pw = words.filter((w) => w.page === page);
    if (pw.length === 0) continue;
    const sheet = sheetOf(pw) || `p. ${page}`;
    const lines = toLines(pw);
    for (const b of blocks(pw)) {
      // A remarks block under a schedule takes its item from the schedule's title.
      let scheduleTitle: Word[] | null = null;
      if (/^REMARKS:?$/i.test(b.words[0]!.text)) {
        const above = lines
          .filter((l) => l.bottom <= b.words[0]!.top && l.top > b.words[0]!.top - 260)
          .map((l) => l.words.filter((w) => w.x0 >= b.x0 - 40 && w.x1 <= b.x1 + 400))
          .filter((ws) => ws.some((w) => /^SCHEDULE$/i.test(w.text)));
        const last = above.at(-1);
        if (last) scheduleTitle = last.slice(0, last.findIndex((w) => /^SCHEDULE$/i.test(w.text)) + 1);
      }
      let cur: Word[] = [];
      let note: string | null = null;
      const flush = () => {
        if (cur.length === 0) return;
        const starts: number[] = [];
        let text = '';
        for (const w of cur) {
          starts.push(text.length + (text ? 1 : 0));
          text += (text ? ' ' : '') + w.text;
        }
        out.push({ page, sheet, words: cur, text, starts, note, noteId, scheduleTitle });
        cur = [];
      };
      for (const w of b.words) {
        // A note number on its own ("26.", "2)") or glued to the first word ("4.PROVIDE").
        const glued = /^\(?([0-9]{1,2}|[A-Z])[.)](?=[A-Z(])/.exec(w.text);
        if ((LABEL.test(w.text) || glued) && (cur.length === 0 || /[.:]$/.test(cur.at(-1)!.text))) {
          flush();
          note = glued ? glued[1]! : w.text.replace(/[().]/g, '');
          noteId++;
        }
        cur.push(w);
        if (/\.$/.test(w.text) && !LABEL.test(w.text) && !/^(ETC|NO|I\.E|E\.G)\.$/i.test(w.text)) flush();
      }
      flush();
    }
  }
  return out;
}

/** The words a regex match covers, as a quote with its exact text and box. */
function quote(s: Sentence, start: number, end0: number, label: SheetQuote['label']): SheetQuote {
  // Trim spaces and trailing commas so the quote is exactly the phrase on the sheet.
  while (start < end0 && s.text[start] === ' ') start++;
  let end = end0;
  while (end > start && /[\s,]/.test(s.text[end - 1]!)) end--;
  const ws = s.words.filter((_, i) => s.starts[i]! < end && s.starts[i]! + s.words[i]!.text.length > start);
  return {
    label,
    text: s.text.slice(start, end),
    box: { page: s.page, x0: Math.min(...ws.map((w) => w.x0)), x1: Math.max(...ws.map((w) => w.x1)), top: Math.min(...ws.map((w) => w.top)), bottom: Math.max(...ws.map((w) => w.bottom)) },
  };
}

function wordsQuote(ws: Word[], label: SheetQuote['label']): SheetQuote {
  return {
    label,
    text: ws.map((w) => w.text).join(' '),
    box: { page: ws[0]!.page, x0: Math.min(...ws.map((w) => w.x0)), x1: Math.max(...ws.map((w) => w.x1)), top: Math.min(...ws.map((w) => w.top)), bottom: Math.max(...ws.map((w) => w.bottom)) },
  };
}

/** Items named in a span of the sentence, with the match's position. */
function itemsIn(s: Sentence, from: number, to: number): { item: string; start: number; end: number }[] {
  const out: { item: string; start: number; end: number }[] = [];
  const span = s.text.slice(from, to);
  for (const { item, pattern } of NOTE_ITEMS) {
    const m = new RegExp(pattern.source, 'id').exec(span);
    if (m?.indices) out.push({ item, start: from + m.indices[0]![0], end: from + m.indices[0]![1] });
  }
  return out;
}

/** Who wrote the sheet: a "DIVISION 26 …" heading at the top of the page, else the discipline letter of the sheet number. */
function author(pageWords: Word[], sheet: string): { division: Division; quote: SheetQuote; what: string } | null {
  const H = Math.max(...pageWords.map((w) => w.bottom));
  for (const l of toLines(pageWords.filter((w) => w.top < H * 0.15))) {
    const i = l.words.findIndex((w, k) => /^DIVISION$/i.test(w.text) && /^\d{2}$/.test(l.words[k + 1]?.text ?? ''));
    if (i >= 0) {
      const d = l.words[i + 1]!.text as Division;
      const end = l.words.findIndex((w, k) => k > i + 1 && /^(\d+\.|[A-Z]\.)$/.test(w.text));
      const ws = l.words.slice(i, end > 0 ? end : undefined);
      if (['22', '23', '26', '27', '28'].includes(d)) return { division: d, quote: wordsQuote(ws, 'party'), what: `the sheet heading "${ws.map((w) => w.text).join(' ')}"` };
    }
  }
  const disc: [RegExp, Division, string][] = [
    [/^M/i, '23', 'mechanical'],
    [/^E/i, '26', 'electrical'],
    [/^P/i, '22', 'plumbing'],
    [/^FA/i, '28', 'fire alarm'],
  ];
  const hit = disc.find(([re]) => re.test(sheet));
  const word = pageWords.find((w) => w.text === sheet);
  if (!hit || !word) return null;
  return { division: hit[1], quote: wordsQuote([word], 'party'), what: `${hit[2]} sheet ${sheet}` };
}

/**
 * Read responsibility claims from every sentence on the sheets. Returns the
 * claims and the trades the notes name but never assign any work to.
 */
export function readDrawingNotes(words: Word[], pageCount: number): { claims: ResponsibilityClaim[]; undefinedParties: UndefinedParty[] } {
  const sentences = noteSentences(words, pageCount);
  const claims: ResponsibilityClaim[] = [];
  const authors = new Map<number, ReturnType<typeof author>>();
  const authorOf = (s: Sentence) => {
    if (!authors.has(s.page)) authors.set(s.page, author(words.filter((w) => w.page === s.page), s.sheet));
    return authors.get(s.page)!;
  };

  const push = (s: Sentence, item: string, itemQuote: SheetQuote, roles: Role[], roleQuote: SheetQuote, party: { division: Division; label: string }, partyQuote: SheetQuote, implied: string | null) => {
    for (const role of roles) {
      claims.push({
        item,
        role,
        party: party.division,
        partyLabel: party.label,
        sectionDivision: authorOf(s)?.division ?? 'others',
        qualifier: null,
        phrase: roleQuote.text,
        source: { document: `Sheet ${s.sheet}`, location: `p. ${s.page}${s.note ? `, note ${s.note}` : ''}`, text: s.text },
        at: { page: s.page, sheet: s.sheet, quotes: [itemQuote, roleQuote, partyQuote, wordsQuote(s.words, 'sentence')], implied },
      });
    }
  };

  let lastImperative: { s: Sentence; roles: Role[]; roleQuote: SheetQuote } | null = null;
  for (const s of sentences) {
    const upper = s.text.toUpperCase();
    const fromTitle = s.scheduleTitle ? itemsIn({ ...s, text: s.scheduleTitle.map((w) => w.text).join(' ') }, 0, Infinity) : [];
    const titleQuote = s.scheduleTitle ? wordsQuote(s.scheduleTitle, 'item') : null;
    const itemFor = (from: number, to: number) => {
      const found = itemsIn(s, from, to).map((i) => ({ item: i.item, q: quote(s, i.start, i.end, 'item') }));
      if (found.length) return found;
      return fromTitle.length && titleQuote ? fromTitle.map((i) => ({ item: i.item, q: titleQuote })) : [];
    };

    // "… SUPPLIED AND WIRED BY THE ELECTRICAL CONTRACTOR", "TO BE BY FAN COIL MANUFACTURER"
    const passive = [...upper.matchAll(PASSIVE)];
    const installElsewhere = passive.some((m) => /INSTALL|MOUNT|SET\s+IN\s+PLACE/.test(m[1]!));
    for (const m of passive) {
      let roles = rolesOf(m[1]!);
      if (/PROVIDED/.test(m[1]!) && installElsewhere && !/INSTALL|MOUNT/.test(m[1]!)) roles = roles.filter((r) => r !== 'install');
      const [a, b] = m.indices![0]!;
      const [pa, pb] = m.indices![1]!;
      const partyStart = m.indices!.slice(2).find((x) => x)![0];
      for (const { item, q } of itemFor(0, s.text.length)) push(s, item, q, roles, quote(s, pa, pb, 'role'), partyOf(m, 2), quote(s, partyStart, b, 'party'), null);
      void a;
    }
    for (const m of upper.matchAll(TO_BE_BY)) {
      const [, b] = m.indices![0]!;
      const partyStart = m.indices!.slice(1).find((x) => x)![0];
      for (const { item, q } of itemFor(0, m.indices![0]![0])) push(s, item, q, ['furnish'], quote(s, m.indices![0]![0], partyStart, 'role'), partyOf(m, 1), quote(s, partyStart, b, 'party'), null);
    }
    // "THE MECHANICAL CONTRACTOR SHALL MOUNT … DUCT SMOKE DETECTORS …"
    for (const m of upper.matchAll(SHALL)) {
      const [ps] = m.indices![0]!;
      const verbs = [m[5], m[6]].filter(Boolean).join(' AND ');
      const vStart = m.indices![5]![0];
      const vEnd = (m.indices![6] ?? m.indices![5])![1];
      const partyEnd = m.indices!.slice(1, 5).filter(Boolean).map((x) => x![1]).sort((x, y) => y - x)[0]!;
      const nextBy = upper.slice(vEnd).search(/\bB\s?Y\b/);
      const itemsTo = nextBy >= 0 ? vEnd + nextBy : s.text.length;
      for (const { item, q } of itemsIn(s, vEnd, itemsTo).map((i) => ({ item: i.item, q: quote(s, i.start, i.end, 'item') }))) {
        push(s, item, q, rolesOf(verbs), quote(s, vStart, vEnd, 'role'), partyOf(m, 1), quote(s, ps, partyEnd, 'party'), null);
      }
    }
    // Imperatives with no party, on a sheet whose discipline or heading says who is speaking.
    const imp = IMPERATIVE.exec(upper);
    const who = authorOf(s);
    if (imp?.indices && who) {
      const [vs, ve] = imp.indices[1]!;
      const roles = rolesOf(imp[1]!);
      const objEnd = (() => {
        const k = upper.slice(ve).search(/\b(FOR|TO|IN|WITH|AT|WHERE|PER|ON|AS|THAT|WHICH|NECESSARY|REQUIRED)\b/);
        return k >= 0 ? ve + k : s.text.length;
      })();
      const roleQuote = quote(s, vs, ve, 'role');
      const implied = `no party named; ${who.what}`;
      const party = { division: who.division, label: who.quote.text };
      for (const { item, q } of itemsIn(s, ve, objEnd).map((i) => ({ item: i.item, q: quote(s, i.start, i.end, 'item') }))) push(s, item, q, roles, roleQuote, party, who.quote, implied);
      // "FURNISH AND INSTALL ALL CONDUIT, WIRING … TO COMPLETE CONNECTION OF ALL MOTORS AND CONTROLS": the wiring to those items.
      if (/\bWIRING\b/.test(upper.slice(ve, objEnd))) {
        const conn = /\bCONNECTION\s+OF\s+(?:ALL\s+)?/d.exec(upper.slice(objEnd));
        if (conn?.indices) {
          const from = objEnd + conn.indices[0]![1];
          for (const { item, q } of itemsIn(s, from, s.text.length).map((i) => ({ item: i.item, q: quote(s, i.start, i.end, 'item') }))) {
            push(s, item, q, ['wire'], quote(s, vs, objEnd, 'role'), party, who.quote, implied);
          }
        }
      }
      lastImperative = { s, roles, roleQuote: quote(s, vs, objEnd, 'role') };
    } else if (THIS_SHALL_INCLUDE.test(upper) && lastImperative && lastImperative.s.noteId === s.noteId && who) {
      // "THIS SHALL INCLUDE THE HIGH AND LOW VOLTAGE CONTROL WIRING." carries the roles of the sentence before it.
      const implied = `roles from the previous sentence; no party named; ${who.what}`;
      for (const { item, q } of itemsIn(s, 0, s.text.length).map((i) => ({ item: i.item, q: quote(s, i.start, i.end, 'item') }))) {
        push(s, item, q, lastImperative.roles, lastImperative.roleQuote, { division: who.division, label: who.quote.text }, who.quote, implied);
      }
    } else if (!imp) {
      if (s.note !== null) lastImperative = null;
    }
    // "… FURNISHED FOR INSTALLATION UNDER THIS DIVISION": installed by the sheet's division.
    const under = UNDER_THIS_DIVISION.exec(upper);
    if (under?.indices && who) {
      const [us, ue] = under.indices[0]!;
      for (const { item, q } of itemsIn(s, 0, us).map((i) => ({ item: i.item, q: quote(s, i.start, i.end, 'item') }))) {
        push(s, item, q, ['install'], quote(s, us, ue, 'role'), { division: who.division, label: who.quote.text }, who.quote, `"this Division"; ${who.what}`);
      }
    }
  }

  // Trades the notes name but never give any work to.
  const assigned = new Set(claims.map((c) => c.party));
  const seen = new Set<string>();
  const undefinedParties: UndefinedParty[] = [];
  for (const s of sentences) {
    for (const m of s.text.toUpperCase().matchAll(NAMED_TRADE)) {
      const name = m[0].replace(/\s+/g, ' ');
      const hit = TRADES.find(([re]) => re.test(m[1]!.replace(/\s+/g, ' ')));
      if ((hit && assigned.has(hit[1])) || seen.has(name)) continue;
      seen.add(name);
      const noteItems = [...new Set(sentences.filter((x) => x.noteId === s.noteId).flatMap((x) => itemsIn(x, 0, x.text.length).map((i) => i.item)))];
      undefinedParties.push({ name, quote: quote(s, m.indices![0]![0], m.indices![0]![1], 'party'), sheet: s.sheet, sentence: s.text, items: noteItems });
    }
  }
  return { claims, undefinedParties };
}

const who = (c: ResponsibilityClaim) => (c.party === 'others' ? (c.partyLabel ?? 'others') : `Division ${c.party}${c.partyLabel && !/^[A-Z]{1,2}\d/.test(c.partyLabel) && !/^DIVISION/i.test(c.partyLabel) ? ` (${c.partyLabel.toLowerCase()})` : ''}`);
const partyKey = (c: ResponsibilityClaim) => (c.party === 'others' ? `others:${(c.partyLabel ?? '').toUpperCase()}` : c.party);
const where = (c: ResponsibilityClaim) => `${c.source.document}, ${c.source.location}`;

/**
 * The responsibility grid for items the drawings talk about. For each item
 * and each role that applies to it:
 * - overlap: two notes give the same role to different trades
 * - gap: the item is required somewhere, but no note names who does this role
 * - consistent / single-source: one trade, said once or more than once
 * All of them are candidates for a person to confirm, not verdicts.
 */
export function noteMatrix(claims: ResponsibilityClaim[]): ResponsibilityCell[] {
  const cells: ResponsibilityCell[] = [];
  for (const { item, roles } of NOTE_ITEMS) {
    const mine = claims.filter((c) => c.item === item);
    if (mine.length === 0) continue;
    for (const role of roles) {
      const cs = mine.filter((c) => c.role === role);
      const parties = [...new Map(cs.map((c) => [partyKey(c), c])).values()];
      const verb = { furnish: 'furnishes', install: 'installs', wire: 'wires' }[role];
      if (cs.length === 0) {
        const related = role === 'wire' ? claims.filter((c) => c.item === 'Control wiring') : [];
        cells.push({
          item,
          role,
          status: 'gap',
          claims: [],
          summary: `Candidate RFI: the notes require ${item.toLowerCase()} (${[...new Set(mine.map(where))].join('; ')}) but none says who ${verb} them.${
            related.length ? ` ${where(related[0]!)} gives "${related[0]!.at?.quotes.find((q) => q.label === 'item')?.text ?? 'control wiring'}" to ${who(related[0]!)}; it may cover this. Confirm.` : ' Confirm with the engineer.'
          }`,
        });
      } else if (parties.length > 1) {
        cells.push({
          item,
          role,
          status: 'overlap',
          claims: cs,
          summary: `Candidate RFI: two notes say different trades ${role} ${item.toLowerCase()}: ${parties.map((c) => `${where(c)} says ${who(c)}`).join('; ')}. Confirm which trade carries it, so it is priced once.`,
        });
      } else {
        const sources = new Set(cs.map(where));
        cells.push({
          item,
          role,
          status: sources.size > 1 ? 'consistent' : 'single-source',
          claims: cs,
          summary: sources.size > 1 ? `Every note agrees: ${who(cs[0]!)} ${verb} it.` : `Only ${where(cs[0]!)} says who ${verb} it: ${who(cs[0]!)}.`,
        });
      }
    }
  }
  return cells;
}
