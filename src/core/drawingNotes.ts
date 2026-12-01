import { sheetOf, toLines, type Airflow, type Word } from './pdfTables.ts';
import { ITEMS } from './specs.ts';
import type { Division, NoteQuestion, ResponsibilityCell, ResponsibilityClaim, Role, SheetQuote, SheetText, UndefinedParty } from './types.ts';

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

/** Which items a general clause about "all motors" or "all controls" covers: motor-driven equipment and its controllers, and controls. */
const GENERAL_KIND: Record<string, 'motor' | 'control' | undefined> = { 'Motor starters': 'motor', 'Variable frequency drives': 'motor' };

/**
 * Interface items seen in drawing notes, in display order: the spec items plus
 * two that drawings mention by name. Roles are the ones that apply: wiring and
 * power items are themselves the wiring, and a disconnect switch's wiring is
 * the branch circuit, so neither has a separate "wire" role.
 */
export const NOTE_ITEMS: { item: string; pattern: RegExp; roles: Role[]; kind?: 'motor' | 'control' }[] = [
  ...ITEMS.map((i) => ({ ...i, roles: (/wiring|power to|disconnect/i.test(i.item) ? ['furnish', 'install'] : ['furnish', 'install', 'wire']) as Role[], kind: GENERAL_KIND[i.item] })),
  { item: 'Thermostats', pattern: /\bthermostats?\b/i, roles: ['furnish', 'install', 'wire'], kind: 'control' },
  { item: 'Motors', pattern: /\bmotors\b(?!\s+starters?)/i, roles: ['furnish', 'install', 'wire'], kind: 'motor' },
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
export interface NotesReading {
  claims: ResponsibilityClaim[];
  undefinedParties: UndefinedParty[];
  /** Responsibilities no sheet assigns, and wiring a general clause may or may not cover. */
  questions: NoteQuestion[];
  /** Where the sheets define "provide", if they do. */
  provide: SheetText | null;
  /** Airflow stated in notes rather than schedules ("HX-1 MAINTAINS 8000 CFM"), with what on the sheets shows the unit in scope. */
  notedAirflow: NotedAirflow[];
}

export interface NotedAirflow {
  tag: string;
  cfm: number;
  quote: SheetText;
  /** Phrases that put the unit in this project's work: notes with work on it, plan tags. Empty when nothing does. */
  scope: SheetText[];
}

export function readDrawingNotes(words: Word[], pageCount: number): NotesReading {
  const sentences = noteSentences(words, pageCount);
  const claims: ResponsibilityClaim[] = [];
  const authors = new Map<number, ReturnType<typeof author>>();
  const authorOf = (s: Sentence) => {
    if (!authors.has(s.page)) authors.set(s.page, author(words.filter((w) => w.page === s.page), s.sheet));
    return authors.get(s.page)!;
  };

  const push = (s: Sentence, item: string, itemQuote: SheetQuote, roles: Role[], roleQuote: SheetQuote, party: { division: Division; label: string }, partyQuote: SheetQuote, implied: string | null, extra: { general?: boolean; factory?: boolean } = {}) => {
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
        at: { page: s.page, sheet: s.sheet, quotes: [itemQuote, roleQuote, partyQuote, wordsQuote(s.words, 'sentence')], implied, ...extra },
      });
    }
  };

  let lastImperative: { s: Sentence; roles: Role[]; roleQuote: SheetQuote } | null = null;
  // "… NECESSARY TO COMPLETE CONNECTION OF ALL MOTORS AND CONTROLS": wiring for every motor-driven item and control on the set.
  const generalClauses: { s: Sentence; kinds: ('motor' | 'control')[]; itemQuote: SheetQuote; roleQuote: SheetQuote; party: { division: Division; label: string }; partyQuote: SheetQuote; who: string }[] = [];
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
      for (const { item, q } of itemsIn(s, ve, objEnd).map((i) => ({ item: i.item, q: quote(s, i.start, i.end, 'item') }))) {
        // "PROVIDE FACTORY MOTOR STARTERS": part of the unit as shipped.
        const factory = /\bFACTORY\s*$/.test(upper.slice(0, q.text ? upper.indexOf(q.text, ve) : 0));
        push(s, item, q, roles, roleQuote, party, who.quote, factory ? `${implied}; factory item, internal to the unit` : implied, factory ? { factory } : {});
      }
      // "FURNISH AND INSTALL ALL CONDUIT, WIRING … TO COMPLETE CONNECTION OF ALL MOTORS AND CONTROLS": the wiring to those items.
      if (/\bWIRING\b/.test(upper.slice(ve, objEnd))) {
        const conn = /\bCONNECTION\s+OF\s+(?:ALL\s+)?/d.exec(upper.slice(objEnd));
        if (conn?.indices) {
          const from = objEnd + conn.indices[0]![1];
          for (const { item, q } of itemsIn(s, from, s.text.length).map((i) => ({ item: i.item, q: quote(s, i.start, i.end, 'item') }))) {
            push(s, item, q, ['wire'], quote(s, vs, objEnd, 'role'), party, who.quote, implied);
          }
          const all = /^(MOTORS(?:\s+AND\s+CONTROLS)?|CONTROLS(?:\s+AND\s+MOTORS)?)\b/.exec(upper.slice(from));
          if (/\bALL\s+$/.test(upper.slice(0, from)) && all) {
            const start = upper.lastIndexOf('ALL', from);
            generalClauses.push({
              s,
              kinds: [...(/MOTORS/.test(all[1]!) ? ['motor' as const] : []), ...(/CONTROLS/.test(all[1]!) ? ['control' as const] : [])],
              itemQuote: quote(s, start, from + all[1]!.length, 'item'),
              roleQuote: quote(s, vs, objEnd, 'role'),
              party,
              partyQuote: who.quote,
              who: who.what,
            });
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

  // General clauses: the wire role for every motor-driven item and control the set mentions, unless that sentence already named it.
  for (const g of generalClauses) {
    for (const { item, roles, kind } of NOTE_ITEMS) {
      if (!kind || !g.kinds.includes(kind) || !roles.includes('wire')) continue;
      if (!claims.some((c) => c.item === item) || claims.some((c) => c.item === item && c.role === 'wire' && c.source.text === g.s.text)) continue;
      push(g.s, item, g.itemQuote, ['wire'], g.roleQuote, g.party, g.partyQuote, `assigned by general clause; no party named; ${g.who}`, { general: true });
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
      const support = noteItems.flatMap((item) => legendEntries(words, pageCount, m[1]!.replace(/\s+/g, ' '), item));
      undefinedParties.push({ name, quote: quote(s, m.indices![0]![0], m.indices![0]![1], 'party'), sheet: s.sheet, sentence: s.text, items: noteItems, ...(support.length ? { support } : {}) });
    }
  }
  return { claims, undefinedParties, questions: noteQuestions(sentences, claims), provide: provideDefinition(sentences), notedAirflow: notedAirflow(sentences) };
}

const WORK = /\b(PROVIDE|REPLACE|REPLACEMENT|REMOVE|NEW)\b/;

/** A sentence quoted from its first note label or work verb, dropping headings run into it ("FLAG NOTES 1. PROVIDE …"). */
function fromWork(s: Sentence): SheetText {
  const m = /(?:\b\d{1,2}\.\s*)?\b(PROVIDE|REPLACE|REMOVE|PREPARE|EXISTING|VERIFY|INTERCEPT)\b/d.exec(s.text);
  return m?.indices ? located(s, quote(s, m.indices[0]![0], s.text.length, 'sentence')) : sentenceText(s);
}

/** Airflow a note states for a tagged unit, and whatever on the sheets shows that unit is part of this project's work. */
function notedAirflow(sentences: Sentence[]): NotedAirflow[] {
  const out: NotedAirflow[] = [];
  for (const s of sentences) {
    const m = /\(([A-Z]{1,4}-\d+)\)[^.]*?\b(\d[\d,]*)\s*CFM\b/.exec(s.text);
    if (!m) continue;
    const tag = m[1]!;
    const scope: SheetText[] = [];
    // Work in the same note ("PROVIDE WITH ABB ACH580 VFD."), and in other notes that name the unit ("REMOVE SUPPLY FAN AND MOTOR STATER").
    const named = sentences.filter((x) => x !== s && new RegExp(String.raw`\(${tag}\)`).test(x.text));
    for (const x of sentences.filter((y) => y !== s && (y.noteId === s.noteId || named.some((n) => n.noteId === y.noteId)) && WORK.test(y.text))) scope.push(fromWork(x));
    for (const n of named) if (!scope.some((q) => q.text === n.text)) scope.unshift(fromWork(n));
    // The unit tagged on a plan: "(E)HX-1".
    for (const x of sentences) {
      const t = new RegExp(String.raw`(?:^|\s)(\(E\)${tag}\b.*)$`, 'd').exec(x.text);
      if (t?.indices && x.text.length < 40) scope.push({ ...located(x, quote(x, t.indices[1]![0], t.indices[1]![1], 'item')), where: `${x.sheet} plan tag` });
    }
    out.push({ tag, cfm: Number(m[2]!.replace(/,/g, '')), quote: located(s, quote(s, s.text.indexOf('VERIFY') >= 0 ? s.text.indexOf('VERIFY') : 0, s.text.length, 'sentence')), scope });
  }
  return out;
}

const located = (s: Sentence, q: Omit<SheetQuote, 'label'>, where = `${s.sheet}${s.note ? ` note ${s.note}` : ''}`): SheetText => ({ text: q.text, box: q.box, sheet: s.sheet, where });
const sentenceText = (s: Sentence) => located(s, wordsQuote(s.words, 'sentence'));

/**
 * Legend or symbol-list entries that name a trade and an item together, e.g.
 * "FIRE ALARM DUCT SMOKE DETECTOR WITH SAMPLING TUBE" on an electrical legend.
 * Read line by line, since legends are lists rather than sentences.
 */
function legendEntries(words: Word[], pageCount: number, trade: string, item: string): SheetText[] {
  const pattern = NOTE_ITEMS.find((i) => i.item === item)?.pattern;
  if (!pattern) return [];
  const out: SheetText[] = [];
  for (let page = 1; page <= pageCount; page++) {
    const pw = words.filter((w) => w.page === page);
    if (pw.length === 0) continue;
    for (const l of toLines(pw)) {
      // Split the line where a wide gap separates columns.
      const segs: Word[][] = [];
      for (const w of l.words) {
        const p = segs.at(-1)?.at(-1);
        if (p && w.x0 - p.x1 < (w.bottom - w.top) * 2.2) segs.at(-1)!.push(w);
        else segs.push([w]);
      }
      for (const seg of segs) {
        const text = seg.map((w) => w.text).join(' ');
        const at = new RegExp(String.raw`\b${trade.replace(/ /g, '\\s+')}\s+(?=${pattern.source})`, 'i').exec(text);
        if (!at) continue;
        // The entry runs from the trade name to the end of the segment ("S" symbol letters before it are not part of it).
        const from = text.slice(0, at.index).split(' ').filter(Boolean).length;
        const ws = seg.slice(from);
        out.push({ text: ws.map((w) => w.text).join(' '), box: wordsQuote(ws, 'item').box, sheet: sheetOf(pw) || `p. ${page}`, where: `${sheetOf(pw) || `p. ${page}`} legend` });
      }
    }
  }
  return out;
}

/** A definition of "provide" anywhere on the sheets ("PROVIDE: FURNISH AND INSTALL", 'THE TERM "PROVIDE" SHALL MEAN …'). */
function provideDefinition(sentences: Sentence[]): SheetText | null {
  const DEF = /["“]PROVIDE["”]\s*(?:,|IN\s+ITS\s+ENTIRETY,?)?\s*(?:SHALL\s+MEAN|MEANS|IS\s+DEFINED|:|=|-)|\bPROVIDE\s*(?::|=|-|SHALL\s+MEAN|MEANS)\s*(?:TO\s+)?FURNISH/i;
  for (const s of sentences) if (DEF.test(s.text)) return sentenceText(s);
  return null;
}

/** Questions the notes raise outside the grid: work assigned to no one, and wiring a general clause may or may not cover. */
function noteQuestions(sentences: Sentence[], claims: ResponsibilityClaim[]): NoteQuestion[] {
  const out: NoteQuestion[] = [];

  // "SMOKE DETECTORS SHALL BE TESTED BY AN APPROVED TESTING AGENCY …" with no sheet saying who engages the agency.
  const ENGAGE = /\b(ENGAGE|RETAIN|HIRE|EMPLOY|PAY\s+FOR|CONTRACT\s+WITH)\b[^.]{0,80}\b(TESTING\s+AGENCY|SPECIAL\s+INSPECTOR)|\b(TESTING\s+AGENCY|SPECIAL\s+INSPECTOR)[^.]{0,60}\b(ENGAGED|RETAINED|HIRED|EMPLOYED|PAID)\s+BY\b/i;
  const engaged = sentences.find((s) => ENGAGE.test(s.text));
  for (const s of sentences) {
    const m = /\b([A-Z ]+?)\s+SHALL\s+BE\s+(TESTED|INSPECTED)\s+BY\s+AN?\s+(?:APPROVED\s+)?(TESTING\s+AGENCY|SPECIAL\s+INSPECTOR)/.exec(s.text);
    if (!m || engaged) continue;
    const what = m[1]!.trim().replace(/^\d+\.\s*/, '');
    const sameNote = sentences.filter((x) => x.noteId === s.noteId);
    out.push({
      key: `not_assigned:${what}:${s.sheet}`,
      kind: 'not_assigned',
      severity: 'check',
      subject: `${what.toLowerCase().replace(/^./, (c) => c.toUpperCase())} testing: responsibility not assigned (candidate RFI)`,
      detail: `${s.sheet}${s.note ? ` note ${s.note}` : ''} says ${what.toLowerCase()} shall be ${m[2]!.toLowerCase()} ${m[0].slice(m[0].search(/\bBY\b/)).toLowerCase()}, but no sheet says which party engages and pays for it.${sameNote.some((x) => /INSTALLING\s+CONTRACTOR/.test(x.text)) ? ' The note rules out the installing contractor and names no one else.' : ''} Confirm who engages it, so it is priced.`,
      quotes: sameNote.map(sentenceText),
    });
  }

  // VRF communication wiring: thermostats come from the unit manufacturer, and the only wiring assignment is a general clause.
  const vrf = sentences.map((s) => ({ s, m: /\bVARIABLE\s+REFRIGERANT\s+FLOW\b[A-Z ]*?\bSCHEDULE\b/d.exec(s.text) })).find((x) => x.m);
  const byMaker = claims.find((c) => c.item === 'Thermostats' && c.role === 'furnish' && /MANUFACTURER/.test(c.partyLabel ?? ''));
  const wire = claims.filter((c) => c.item === 'Thermostats' && c.role === 'wire');
  if (vrf && byMaker && wire.length > 0 && wire.every((c) => c.at?.general)) {
    const g = wire[0]!;
    const clause = sentences.find((s) => s.text === g.source.text)!;
    const includes = sentences.find((s) => s.noteId === clause.noteId && THIS_SHALL_INCLUDE.test(s.text));
    const maker = sentences.find((s) => s.text === byMaker.source.text)!;
    const mentioned = sentences.some((s) => /\b(COMMUNICATION|TRANSMISSION)\s+(WIRING|CABLE|LINE)S?\b/.test(s.text));
    out.push({
      key: 'confirm:vrf-communication-wiring',
      kind: 'confirm',
      severity: 'check',
      subject: 'VRF communication wiring: confirm it is in the Division 26 control wiring (candidate RFI)',
      detail: `The thermostats are by the fan coil manufacturer (${maker.sheet}${maker.note ? ` note ${maker.note}` : ''}), and the only wiring assignment is ${clause.sheet}'s general clause giving Division 26 the wiring to "all motors and controls"${includes ? ', including "high and low voltage control wiring"' : ''}. Confirm whether that includes the VRF system's communication (transmission) wiring between the fan coils, branch circuit controllers and condensing units.${mentioned ? '' : ' No note on the sheets mentions communication or transmission wiring.'}`,
      quotes: [sentenceText(clause), ...(includes ? [sentenceText(includes)] : []), sentenceText(maker), located(vrf.s, quote(vrf.s, vrf.m!.indices![0]![0], vrf.m!.indices![0]![1], 'item'), vrf.s.sheet)],
    });
  }
  return out;
}

/**
 * Whether a "provide duct smoke detectors for HVAC units supplying N CFM or
 * more" note applies to any unit, using airflow from the equipment schedules
 * only. Units with no scheduled airflow are not judged.
 */
export interface Applicability {
  threshold: number;
  note: SheetText;
  scheduled: Airflow[];
  meeting: Airflow[];
  /** Units whose airflow a note (not a schedule) states at or above the threshold. */
  noted: NotedAirflow[];
}

export function smokeDetectorApplicability(claims: ResponsibilityClaim[], airflow: Airflow[], noted: NotedAirflow[] = []): Applicability | null {
  for (const c of claims.filter((x) => x.item === 'Duct smoke detectors' && x.at)) {
    const m = /\bSUPPLYING\s+([\d,]+)\s+CFM\s+OR\s+MORE\b/.exec(c.source.text);
    if (!m) continue;
    const threshold = Number(m[1]!.replace(/,/g, ''));
    const sentence = c.at!.quotes.find((q) => q.label === 'sentence')!;
    return {
      threshold,
      note: { text: sentence.text, box: sentence.box, sheet: c.at!.sheet, where: `${c.at!.sheet}${/note (\S+)/.exec(c.source.location)?.[0] ? ` ${/note (\S+)/.exec(c.source.location)![0]}` : ''}`, doc: c.at!.doc },
      scheduled: airflow,
      meeting: airflow.filter((a) => a.cfm >= threshold),
      noted: noted.filter((n) => n.cfm >= threshold),
    };
  }
  return null;
}

/** Why an applicability check downgrades the smoke detector cells, or null when it doesn't. */
export function applicabilityNote(a: Applicability | null): string | null {
  if (!a || a.meeting.length > 0 || a.noted.some((n) => n.scope.length > 0)) return null;
  const counts = [...new Map(a.scheduled.map((x) => [x.cfm, a.scheduled.filter((y) => y.cfm === x.cfm).length])).entries()].sort((p, q) => p[0] - q[0]);
  const sheets = [...new Set(a.scheduled.map((x) => x.sheet))].join(', ');
  return a.scheduled.length === 0
    ? `${a.note.where} requires them only for units supplying ${a.threshold.toLocaleString('en-US')} CFM or more, and no equipment schedule gives a supply airflow, so whether any unit qualifies is unknown.`
    : `${a.note.where} requires them only for HVAC units supplying ${a.threshold.toLocaleString('en-US')} CFM or more. The scheduled supply airflows (${sheets}) are ${counts.map(([cfm, n]) => `${cfm} CFM (${n} unit${n === 1 ? '' : 's'})`).join(' and ')}; none reaches ${a.threshold.toLocaleString('en-US')}.${
        a.noted.length ? ` ${a.noted.map((n) => `${n.quote.where} notes ${n.tag} at ${n.cfm} CFM, but nothing on the sheets shows ${n.tag} in this project's work`).join('; ')}.` : ' Units with no scheduled airflow are not judged.'
      } Downgraded to a note: the detectors may not be required.`;
}

/** When a note puts a unit in scope at or above the threshold: what to add to the finding, with the quotes. */
export function applicabilityEvidence(a: Applicability | null): { text: string; quotes: SheetText[] } | null {
  const hits = a?.noted.filter((n) => n.scope.length > 0) ?? [];
  if (!a || hits.length === 0) return null;
  return {
    text: hits
      .map((n) => `The ${a.threshold.toLocaleString('en-US')} CFM note may apply to ${n.tag}: ${n.quote.where} says "${n.quote.text}", and the sheets show ${n.tag} in this project's work (${[...new Set(n.scope.map((q) => q.where))].join('; ')}). No schedule gives ${n.tag}'s airflow.`)
      .join(' '),
    quotes: [a.note, ...hits.flatMap((n) => [n.quote, ...n.scope])],
  };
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
export function noteMatrix(claims: ResponsibilityClaim[], facts: { provide?: SheetText | null; applicability?: Applicability | null } = {}): ResponsibilityCell[] {
  const cells: ResponsibilityCell[] = [];
  const downgrade = applicabilityNote(facts.applicability ?? null);
  const applies = applicabilityEvidence(facts.applicability ?? null);
  for (const { item, roles } of NOTE_ITEMS) {
    const mine = claims.filter((c) => c.item === item);
    if (mine.length === 0) continue;
    // Factory items are part of the unit as shipped: shown, but never a scope gap.
    const required = mine.filter((c) => !c.at?.factory);
    for (const role of roles) {
      const cs = mine.filter((c) => c.role === role);
      const parties = [...new Map(cs.map((c) => [partyKey(c), c])).values()];
      const verb = { furnish: 'furnishes', install: 'installs', wire: 'wires' }[role];
      if (cs.length === 0 && required.length === 0) continue;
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
      } else if (parties.length > 1 && parties.some((c) => /^PROVIDE$/i.test(c.phrase))) {
        // One side only says "PROVIDE": whether that includes installing is a matter of definition.
        const said = parties.map((c) => `${where(c)} says ${/^PROVIDE$/i.test(c.phrase) ? `"PROVIDE" (${who(c)})` : `${who(c)} ("${c.phrase}")`}`).join('; ');
        cells.push({
          item,
          role,
          status: 'ambiguous',
          claims: cs,
          summary: `${downgrade && item === 'Duct smoke detectors' ? '' : 'Candidate RFI. '}Ambiguous: both trades may price ${role === 'install' ? 'installation' : role === 'furnish' ? 'furnishing' : 'wiring'}. ${said}. ${
            facts.provide ? `The set defines "provide" (${facts.provide.where}): "${facts.provide.text}"` : `'provide' is not defined on the sheets, so it is unclear whether it includes ${role === 'install' ? 'installation' : role === 'wire' ? 'wiring' : 'furnishing'}.`
          } Confirm which trade carries it, so it is priced once.`,
          ...(downgrade && item === 'Duct smoke detectors' ? { severity: 'info' as const, why: downgrade } : {}),
          ...(applies && item === 'Duct smoke detectors' ? { why: applies.text, evidence: applies.quotes } : {}),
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
        const general = cs.every((c) => c.at?.general) ? ' Assigned by general clause, not by a note naming this item.' : '';
        const factory = cs.every((c) => c.at?.factory) ? ' Factory item, internal to the unit.' : '';
        cells.push({
          item,
          role,
          status: sources.size > 1 ? 'consistent' : 'single-source',
          claims: cs,
          summary: (sources.size > 1 ? `Every note agrees: ${who(cs[0]!)} ${verb} it.` : `Only ${where(cs[0]!)} says who ${verb} it: ${who(cs[0]!)}.`) + general + factory,
        });
      }
    }
  }
  return cells;
}

/** Every phrase on the given pages that matches `re`, quoted with its box (e.g. a schedule's general notes). */
export function findSheetText(words: Word[], pages: number[], re: RegExp): SheetText[] {
  const out: SheetText[] = [];
  for (const s of noteSentences(words.filter((w) => pages.includes(w.page)), Math.max(0, ...pages))) {
    const m = new RegExp(re.source, re.flags.replace('g', '') + (re.flags.includes('d') ? '' : 'd')).exec(s.text);
    if (m?.indices) out.push(located(s, quote(s, m.indices[0]![0], m.indices[0]![1], 'sentence')));
  }
  return out;
}
