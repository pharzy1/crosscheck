import { CONDUCTOR_NOTE, SET_BASIS_NOTE, checkSupply, conductorAmpacity, nameplateVolts, parseAmpacityBasis, parseSystem, phaseConductor } from './electrical.ts';
import { findSheetText } from './drawingNotes.ts';
import { CONN_HEADER, type Box, type Provenance, type Word } from './pdfTables.ts';
import { canonicalTag, parseMechanicalSchedule, parsePanelSchedules } from './schedules.ts';
import type { Circuit, Equipment, Severity, SheetText } from './types.ts';

/**
 * Three documents describe the same electrical connection: the mechanical
 * equipment schedule (nameplate data), the electrical connection schedule
 * (what the electrical engineer sized from) and the panel schedules (what is
 * actually built). Each pair is compared unit by unit; a disagreement between
 * any two is a candidate for a person to confirm, cited with both boxes, even
 * when the third document agrees with one of them.
 */

/** One document's value, with where it sits on the sheet when the value came from a PDF. */
export interface CrossValue {
  sheet: string;
  what: string;
  value: string;
  box: Box | null;
  doc?: number;
}

export type CrossCode = 'mechanical_vs_connection' | 'connection_vs_panel' | 'circuit_mismatch' | 'not_on_schedule' | 'conductor_undersized' | 'conductor_basis';

export interface CrossFinding {
  id: string;
  code: CrossCode;
  severity: Severity;
  tags: string[];
  title: string;
  detail: string;
  values: CrossValue[];
  quotes: SheetText[];
}

/** A row of the electrical connection schedule, as read. */
export interface ConnectionRow {
  tag: string;
  mca: number | null;
  mocp: number | null;
  volts: string;
  phase: 1 | 3 | null;
  wire: string;
  disconnect: string;
  panel: string | null;
  circuits: number[];
  circuitText: string;
  sheet: string;
}

const n = (s: string | undefined) => {
  const m = /\d+(?:\.\d+)?/.exec(s ?? '');
  return m ? Number(m[0]) : null;
};

export function parseConnections(rows: string[][]): ConnectionRow[] {
  const at = (k: string) => CONN_HEADER.indexOf(k);
  return rows.slice(1).map((r) => {
    const circuitText = r[at('Circuit')] ?? '';
    const m = /^\s*([A-Z0-9]+)\s*-\s*([\d,\s]+)$/i.exec(circuitText);
    const phase = n(r[at('Phases')]);
    return {
      tag: r[at('Tag')]!,
      mca: n(r[at('MCA')]),
      mocp: n(r[at('MOCP')]),
      volts: r[at('Voltage')] ?? '',
      phase: phase === 1 || phase === 3 ? phase : null,
      wire: r[at('Wire')] ?? '',
      disconnect: r[at('Disc/Fuse/Poles')] ?? '',
      panel: m ? m[1]!.toUpperCase() : null,
      circuits: m ? m[2]!.split(/[,\s]+/).filter(Boolean).map(Number).sort((a, b) => a - b) : [],
      circuitText,
      sheet: r[at('Sheet')] ?? 'Connection schedule',
    };
  });
}

const numbers = (c: Circuit) => c.circuit.split(/[-,\s]+/).filter(Boolean).map(Number).sort((a, b) => a - b);
const same = (a: number[], b: number[]) => a.length === b.length && a.every((x, i) => x === b[i]);
const fmt = (x: number | null) => (x === null ? '—' : String(x));

export interface CrossInput {
  mechanical: string[][];
  connections: string[][];
  panels: string[][];
  /** Boxes for each row, keyed "eq:TAG", "conn:TAG", "ckt:PANEL:CIRCUIT"; optional (CSV input has none). */
  provenance?: Record<string, Provenance & { doc?: number }>;
  /** The connection schedule's own notes: the disconnect key and the conductor basis. */
  notes?: { disconnects?: SheetText[]; conductors?: SheetText[] };
}

export function crossCheck(input: CrossInput): CrossFinding[] {
  const conn = parseConnections(input.connections);
  if (conn.length === 0) return [];
  const mech = new Map(parseMechanicalSchedule(input.mechanical).map((e) => [canonicalTag(e.tag), e]));
  const circuits = input.panels.length > 1 ? parsePanelSchedules(input.panels) : [];
  const prov = input.provenance ?? {};
  const out: CrossFinding[] = [];
  const push = (f: Omit<CrossFinding, 'id' | 'quotes'> & { quotes?: SheetText[] }) => out.push({ id: `x${out.length + 1}`, quotes: [], ...f });

  const eqSheet = (e: Equipment) => prov[`eq:${canonicalTag(e.tag)}`]?.sheet ?? e.source.document;
  const ckSheet = (c: Circuit) => prov[`ckt:${c.panel}:${c.circuit}`]?.sheet ?? c.sheet;
  const box = (key: string, field: string) => {
    const p = prov[key];
    return p ? { box: p.fields[field] ?? p.row, doc: p.doc } : { box: null };
  };
  const eqVal = (e: Equipment, what: string, value: string, field = what): CrossValue => ({ sheet: eqSheet(e), what, value, ...box(`eq:${canonicalTag(e.tag)}`, field) });
  const cnVal = (r: ConnectionRow, what: string, value: string, field = what): CrossValue => ({ sheet: r.sheet, what, value, ...box(`conn:${canonicalTag(r.tag)}`, field) });
  const ckVal = (c: Circuit, what: string, value: string, field = what): CrossValue => ({ sheet: ckSheet(c), what, value, ...box(`ckt:${c.panel}:${c.circuit}`, field) });
  const cktName = (c: Circuit) => `${c.panel} ${c.circuit}`;
  const forTag = (tag: string) => circuits.find((c) => c.tags.some((t) => canonicalTag(t) === canonicalTag(tag)));

  // Mechanical schedule against the connection schedule: did the electrical engineer size from the same data?
  for (const r of conn) {
    const e = mech.get(canonicalTag(r.tag));
    if (!e) continue;
    const diffs: { what: string; m: string; c: string; mField: string; cField: string }[] = [];
    const mv = nameplateVolts(e.voltsText)[0] ?? null;
    const cv = n(r.volts);
    if (mv !== null && cv !== null && mv !== cv) diffs.push({ what: 'voltage', m: e.voltsText, c: r.volts, mField: 'Volts', cField: 'Voltage' });
    if (r.phase !== null && e.phase !== r.phase) diffs.push({ what: 'phase', m: String(e.phase), c: String(r.phase), mField: 'Volts', cField: 'Phases' });
    if (e.mca !== null && r.mca !== null && e.mca !== r.mca) diffs.push({ what: 'MCA', m: fmt(e.mca), c: fmt(r.mca), mField: 'MCA', cField: 'MCA' });
    if (e.mocp !== null && r.mocp !== null && e.mocp !== r.mocp) diffs.push({ what: 'MOCP', m: fmt(e.mocp), c: fmt(r.mocp), mField: 'MOCP', cField: 'MOCP' });
    if (diffs.length === 0) continue;
    const ck = forTag(r.tag);
    const panelSays = ck ? ` The panel schedule (${ckSheet(ck)}, ${cktName(ck)}) has a ${ck.breaker} A breaker${r.mocp === ck.breaker ? `, matching ${r.sheet}` : e.mocp === ck.breaker ? `, matching ${eqSheet(e)}` : ''}.` : '';
    push({
      code: 'mechanical_vs_connection',
      severity: 'check',
      tags: [r.tag],
      title: `${r.tag}: ${eqSheet(e)} and ${r.sheet} disagree on ${diffs.map((d) => d.what).join(' and ')}`,
      detail: `${diffs.map((d) => { const u = d.what === 'MCA' || d.what === 'MOCP' ? ' A' : d.what === 'voltage' ? ' V' : ''; return `${d.what}: ${eqSheet(e)} says ${d.m}${u}, ${r.sheet} says ${d.c}${u}`; }).join('; ')}. The electrical design may have been sized from different equipment data.${panelSays} Confirm which values are current.`,
      values: diffs.flatMap((d) => [eqVal(e, d.what, d.m, d.mField), cnVal(r, d.what, d.c, d.cField)]),
    });
  }

  // Units on one schedule but not the other.
  const connTags = new Set(conn.map((r) => canonicalTag(r.tag)));
  for (const r of conn) {
    if (mech.size && !mech.has(canonicalTag(r.tag))) {
      const ck = forTag(r.tag);
      push({
        code: 'not_on_schedule',
        severity: 'check',
        tags: [r.tag],
        title: `${r.tag}: on ${r.sheet} but not on the mechanical equipment schedule`,
        detail: `${r.sheet} schedules a connection for ${r.tag}${ck ? ` and ${ckSheet(ck)} feeds it from ${cktName(ck)}` : ''}, but no mechanical equipment schedule lists ${r.tag}. Confirm the tag.`,
        values: [cnVal(r, 'Tag', r.tag), ...(ck ? [ckVal(ck, 'Description', ck.description)] : [])],
      });
    }
  }
  for (const e of mech.values()) {
    if (connTags.has(canonicalTag(e.tag))) continue;
    push({
      code: 'not_on_schedule',
      severity: 'check',
      tags: [e.tag],
      title: `${e.tag}: on ${eqSheet(e)} but not on ${conn[0]!.sheet}`,
      detail: `${eqSheet(e)} schedules ${e.tag} (${e.description}), but the connection schedule on ${conn[0]!.sheet} has no row for it. Confirm whether it needs a connection.`,
      values: [eqVal(e, 'Tag', e.tag)],
    });
  }

  // Connection schedule against the panel schedules: circuit, phase/poles, voltage, and protective device vs breaker.
  const byBreaker = new Map<string, { ck: Circuit; rows: ConnectionRow[] }>();
  for (const r of conn) {
    if (!circuits.length || !r.panel) continue;
    const named = forTag(r.tag);
    const atNumber = circuits.find((c) => c.panel === r.panel && same(numbers(c), r.circuits));
    if (named && (named.panel !== r.panel || !same(numbers(named), r.circuits))) {
      push({
        code: 'circuit_mismatch',
        severity: 'check',
        tags: [r.tag],
        title: `${r.tag}: ${r.sheet} and ${ckSheet(named)} put it on different circuits`,
        detail: `${r.sheet} says ${r.circuitText}; ${ckSheet(named)} lists ${r.tag} on ${cktName(named)}. Confirm the circuit.`,
        values: [cnVal(r, 'Circuit', r.circuitText), ckVal(named, 'Description', named.description)],
      });
    }
    if (!named && atNumber) {
      const others = atNumber.tags.filter((t) => !connTags.has(canonicalTag(t)));
      push({
        code: 'circuit_mismatch',
        severity: 'check',
        tags: [r.tag, ...others],
        title: `${r.tag}: ${r.sheet} puts it on ${cktName(atNumber)}, which ${ckSheet(atNumber)} labels without it`,
        detail: `${r.sheet} says ${r.tag} is on ${r.circuitText}. ${ckSheet(atNumber)} describes ${cktName(atNumber)} as "${atNumber.description}", with no ${r.tag}${others.length ? `; ${others.join(', ')} ${others.length === 1 ? 'is' : 'are'} on no connection schedule, so ${others.length === 1 ? 'it is' : 'one is'} likely ${r.tag} under another tag` : ''}. Confirm the panel schedule label.`,
        values: [cnVal(r, 'Circuit', r.circuitText), cnVal(r, 'Tag', r.tag), ckVal(atNumber, 'Description', atNumber.description)],
      });
    }
    const ck = named ?? atNumber;
    if (!ck) {
      push({
        code: 'not_on_schedule',
        severity: 'check',
        tags: [r.tag],
        title: `${r.tag}: ${r.sheet} gives it ${r.circuitText}, which no panel schedule shows`,
        detail: `No panel schedule names ${r.tag} or has circuit ${r.circuitText}. Confirm the circuit.`,
        values: [cnVal(r, 'Circuit', r.circuitText)],
      });
      continue;
    }
    if (r.phase !== null && r.volts) {
      const sys = parseSystem(ck.systemText) ?? ck.system;
      const s = checkSupply(r.volts, r.phase, sys, ck.poles);
      if (!s.voltageOk || !s.phaseOk) {
        push({
          code: 'connection_vs_panel',
          severity: 'check',
          tags: [r.tag],
          title: `${r.tag}: ${r.sheet} and ${ckSheet(ck)} disagree on ${!s.voltageOk ? 'voltage' : 'phase'}`,
          detail: `${r.sheet} says ${r.volts} V, ${r.phase} phase; ${cktName(ck)} on ${ckSheet(ck)} provides ${s.provides}. Confirm.`,
          values: [cnVal(r, 'Voltage', `${r.volts} V`), cnVal(r, 'Phases', String(r.phase)), ckVal(ck, 'Poles', `${ck.poles}`)],
        });
      }
    }
    if (r.mocp !== null && r.mocp !== ck.breaker) {
      const k = `${ck.panel}:${ck.circuit}`;
      byBreaker.set(k, { ck, rows: [...(byBreaker.get(k)?.rows ?? []), r] });
    }
  }
  for (const { ck, rows } of byBreaker.values()) {
    const r0 = rows[0]!;
    const fused = /^\d+\/\d+\/\d$/.test(r0.disconnect) && input.notes?.disconnects?.length;
    const fuses = [...new Set(rows.map((r) => r.disconnect.split('/')[1]))];
    // Each unit fused at or below its own MOCP: the difference is explained by the disconnects, so it is a note.
    const explained = rows.every((r) => {
      const m = /^\d+\/(\d+)\/\d$/.exec(r.disconnect);
      const mocp = mech.get(canonicalTag(r.tag))?.mocp ?? r.mocp;
      return m && mocp !== null && Number(m[1]) <= mocp;
    });
    push({
      code: 'connection_vs_panel',
      severity: explained && fused ? 'info' : 'check',
      tags: rows.map((r) => r.tag),
      title: `${cktName(ck)}: ${r0.sheet} gives ${rows.length === 1 ? r0.tag : `${rows.length} units`} MOCP ${[...new Set(rows.map((r) => r.mocp))].join('/')} A; ${ckSheet(ck)} shows a ${ck.breaker} A breaker`,
      detail: `${r0.sheet} lists ${rows.map((r) => r.tag).join(', ')} at MOCP ${[...new Set(rows.map((r) => r.mocp))].join('/')} A on ${r0.circuitText}; ${ckSheet(ck)} shows ${cktName(ck)} as a ${ck.breaker} A, ${ck.poles}-pole breaker.${
        fused ? ` ${r0.sheet} also gives each unit a disconnect of ${[...new Set(rows.map((r) => r.disconnect))].join(', ')}, and its schedule notes say disconnects are shown as frame rating / fuse size, which would put a ${fuses.join('/')} A fuse at each unit. If so, the ${ck.breaker} A breaker is not the units' only protection.` : ''
      } Confirm which device is the units' overcurrent protection.`,
      values: [...rows.map((r) => cnVal(r, 'MOCP', `${r.mocp} A`)), ...(fused ? rows.slice(0, 1).map((r) => cnVal(r, 'Disc/Fuse/Poles', r.disconnect)) : []), ckVal(ck, 'Breaker', `${ck.breaker} A`)],
      quotes: fused ? input.notes!.disconnects! : [],
    });
  }

  // Conductors from the connection schedule's wire sizes, against the larger of the two MCAs, at the set's own ampacity basis when it states one.
  const basisQuote = input.notes?.conductors?.[0];
  const basis = basisQuote ? parseAmpacityBasis(basisQuote.text) : null;
  let checked = 0;
  const sizes = new Map<string, { amps: number; column: number }>();
  let margin: { tag: string; conductor: string; amps: number; mca: number } | null = null;
  for (const r of conn) {
    const conductor = phaseConductor(r.wire);
    const a = conductorAmpacity(conductor, basis);
    const e = mech.get(canonicalTag(r.tag));
    const mca = Math.max(e?.mca ?? 0, r.mca ?? 0);
    if (a === null || mca === 0) continue;
    const amp = a.amps;
    checked++;
    sizes.set(conductor!, a);
    if (!margin || amp / mca < margin.amps / margin.mca) margin = { tag: r.tag, conductor: conductor!, amps: amp, mca };
    if (amp < mca) {
      push({
        code: 'conductor_undersized',
        severity: 'must-fix',
        tags: [r.tag],
        title: `${r.tag}: ${conductor} conductors carry ${amp} A, below the ${mca} A MCA`,
        detail: `${r.sheet} sizes ${r.tag} at ${r.wire}; ${conductor} copper is ${amp} A at the ${a.column} °C column (${basis ? SET_BASIS_NOTE : CONDUCTOR_NOTE}), below the MCA of ${mca} A.`,
        values: [cnVal(r, 'Wire', r.wire), ...(e?.mca ? [eqVal(e, 'MCA', `${e.mca} A`)] : []), cnVal(r, 'MCA', `${r.mca} A`)],
      });
    }
  }
  if (checked > 0) {
    const used = [...sizes].map(([size, a]) => `${size} ${a.amps} A (${a.column} °C)`).join(', ');
    push({
      code: 'conductor_basis',
      severity: 'info',
      tags: [],
      title: `Conductors: ${checked} units checked against ${conn[0]!.sheet}'s wire sizes; ${out.some((f) => f.code === 'conductor_undersized') ? 'some below their MCA' : 'none below its MCA'}`,
      detail: `The panel schedules give no wire sizes, so ${conn[0]!.sheet}'s are used, against the larger of the two MCAs. ${
        basis && basisQuote
          ? `Ampacity follows the set's own basis (${basisQuote.where}): ${basis.low} °C for sizes up to ${basis.upTo} AWG, ${basis.high} °C above (${SET_BASIS_NOTE}).`
          : `Ampacity from the 75 °C column (${CONDUCTOR_NOTE}).`
      } Values used: ${used}.${margin ? ` Closest: ${margin.tag}, ${margin.conductor} at ${margin.amps} A for a ${margin.mca} A MCA.` : ''}`,
      values: [],
      quotes: basisQuote ? [basisQuote] : [],
    });
  }
  return out;
}

/**
 * Marks in a panel schedule's notes column ("R", "N", "E", "SR") with the
 * legend line that defines each, e.g. "R - REUSE EXISTING CIRCUIT BREAKER FOR
 * NEW LOAD". Keyed "PANEL CIRCUIT". Only marks the page's own legend defines.
 */
export function panelMarks(words: Word[], provenance: Record<string, Provenance>): Record<string, SheetText[]> {
  const out: Record<string, SheetText[]> = {};
  const legends = new Map<number, Map<string, SheetText>>();
  for (const [key, p] of Object.entries(provenance)) {
    const m = /^ckt:([^:]+):(.+)$/.exec(key);
    if (!m) continue;
    if (!legends.has(p.page)) {
      const defs = new Map<string, SheetText>();
      for (const mark of ['R', 'N', 'E', 'SR']) {
        const q = findSheetText(words, [p.page], new RegExp(String.raw`(?<![A-Z])${mark}\s+-\s+[A-Z][A-Z ]+?(?=\s+(?:R|E|SR|N)\s+-|\.|$)`))[0];
        if (q) defs.set(mark, { ...q, where: `${q.sheet} panel schedule notes` });
      }
      legends.set(p.page, defs);
    }
    const defs = legends.get(p.page)!;
    const r = p.row;
    const mark = words.find((w) => w.page === p.page && defs.has(w.text) && w.top >= r.top - 1 && w.bottom <= r.bottom + 1 && w.x0 >= r.x0 && w.x1 <= r.x1);
    if (!mark) continue;
    out[`${m[1]} ${m[2]}`] = [
      { text: mark.text, box: { page: mark.page, x0: mark.x0, x1: mark.x1, top: mark.top, bottom: mark.bottom }, sheet: p.sheet, where: `${p.sheet} ${m[1]} ${m[2]}, notes column` },
      defs.get(mark.text)!,
    ];
  }
  return out;
}
