import { InputFormatError, locateColumns } from './csv.ts';
import { parseSystem, phaseConductor } from './electrical.ts';
import type { Circuit, Equipment } from './types.ts';

/** An equipment tag: letters, an optional hyphen, digits, optional further segments. RTU-1, EF1, VAV-2-01, P-2. */
const TAG = /^([A-Z]{1,5})-?(\d+(?:-\d+)*)$/;

/** Canonical form of a tag, so "EF1", "EF-1" and "ef-1" compare equal. */
export function canonicalTag(tag: string): string {
  const t = tag.trim().toUpperCase().replace(/\s+/g, '');
  const m = TAG.exec(t);
  return m ? `${m[1]}-${m[2]}` : t;
}

/** The equipment tag a panel circuit names, when its description starts with one ("P-1 VFD" → "P-1"). */
export function tagFromDescription(description: string): string | null {
  const first = description.trim().toUpperCase().split(/\s+/)[0] ?? '';
  return TAG.test(first) ? first : null;
}

/** "EF 3-01 EXHAUST" → "EF 3-01": a tag written with a space. Only trusted when it matches a scheduled tag. */
export function spacedTag(description: string): string | null {
  const [a = '', b = ''] = description.trim().toUpperCase().split(/\s+/);
  return /^[A-Z]{1,5}$/.test(a) && /^\d/.test(b) && TAG.test(a + b) ? `${a} ${b}` : null;
}

/** The first number in a cell: "38.5", "40A", "40/3" (breaker/poles) and "40AT" all read as written. */
function num(text: string | undefined): number {
  const m = /\d+(?:\.\d+)?/.exec(text ?? '');
  return m ? Number(m[0]) : NaN;
}

const MECH = {
  tag: /^(tag|mark|unit|equipment tag)$/i,
  description: /^(description|type|equipment)$/i,
  area: /^(area served|serves|location)$/i,
  volts: /^(volts|voltage|v)$/i,
  phase: /^(phase|ph|Ø)$/i,
  mca: /^(mca|min\.? circuit amp(s|acity)?)$/i,
  mocp: /^(mocp|max\.? overcurrent( protection)?|mop)$/i,
  rating: /^(hp|kw|hp \/ kw|size|capacity)$/i,
  disconnect: /^(disconnect|disc\.?)$/i,
  sheet: /^sheet$/i,
  remarks: /^(remarks|notes)$/i,
};

/** Parse the mechanical equipment schedule. Rows without electrical data (no volts) are skipped. */
export function parseMechanicalSchedule(rows: string[][], documentName = 'Mechanical equipment schedule'): Equipment[] {
  const { header, col } = locateColumns(rows, MECH, ['tag', 'volts', 'phase', 'mca', 'mocp'], 'mechanical equipment schedule');
  const head = rows[header]!;
  const out: Equipment[] = [];
  rows.slice(header + 1).forEach((r, i) => {
    const tag = (r[col.tag] ?? '').trim();
    const voltsText = (r[col.volts] ?? '').trim();
    if (!tag || !voltsText) return;
    const phase = num(r[col.phase]) === 3 ? 3 : 1;
    const mca = num(r[col.mca]);
    const mocp = num(r[col.mocp]);
    if (!Number.isFinite(mca) || !Number.isFinite(mocp)) {
      throw new InputFormatError(`Mechanical schedule row ${i + 1} (${tag}) needs a numeric MCA and MOCP.`);
    }
    const disc = col.disconnect >= 0 ? (r[col.disconnect] ?? '').toLowerCase() : '';
    const sheet = col.sheet >= 0 ? (r[col.sheet] ?? '').trim() : '';
    out.push({
      tag,
      description: col.description >= 0 ? (r[col.description] ?? '').trim() : '',
      areaServed: col.area >= 0 ? (r[col.area] ?? '').trim() : '',
      voltsText,
      phase,
      mca,
      mocp,
      rating: col.rating >= 0 ? (r[col.rating] ?? '').trim() : '',
      disconnect: /unit|integral|factory/.test(disc) ? 'unit-mounted' : /separate|remote|by div|field/.test(disc) ? 'separate' : 'unknown',
      remarks: col.remarks >= 0 ? (r[col.remarks] ?? '').trim() : '',
      source: {
        document: `${sheet ? `${sheet} ` : ''}${documentName}`,
        location: `row ${tag}`,
        text: head
          .map((h, k) => [h.trim(), (r[k] ?? '').trim()] as const)
          .filter(([h, v]) => h && v)
          .map(([h, v]) => `${h}: ${v}`)
          .join(' · '),
      },
    });
  });
  return out;
}

const PANEL = {
  panel: /^panel$/i,
  sheet: /^sheet$/i,
  system: /^(system|voltage|volts)$/i,
  circuit: /^(circuit|ckt|ckt\.? ?no\.?|circuit no\.?)$/i,
  description: /^(description|load|load description)$/i,
  breaker: /^(breaker|trip|breaker \(a\)|trip \(a\)|ocpd)$/i,
  poles: /^(poles|pole|p)$/i,
  wire: /^(wire|conductors|wire size)$/i,
};

/** Parse panel schedules: one row per branch circuit, with the panel name and its system on each row. */
export function parsePanelSchedules(rows: string[][]): Circuit[] {
  const { header, col } = locateColumns(rows, PANEL, ['panel', 'system', 'circuit', 'description', 'breaker', 'poles'], 'panel schedule');
  const head = rows[header]!;
  return rows.slice(header + 1).flatMap((r, i) => {
    const panel = (r[col.panel] ?? '').trim();
    const description = (r[col.description] ?? '').trim();
    if (!panel || !description) return [];
    const systemText = (r[col.system] ?? '').trim();
    const system = parseSystem(systemText);
    if (!system) throw new InputFormatError(`Panel ${panel}, row ${i + 1}: couldn't read the system voltage "${systemText}".`);
    const polesN = num(r[col.poles]);
    const poles = polesN === 3 ? 3 : polesN === 2 ? 2 : 1;
    const wireText = col.wire >= 0 ? (r[col.wire] ?? '').trim() : '';
    const sheet = col.sheet >= 0 ? (r[col.sheet] ?? '').trim() : '';
    const circuit = (r[col.circuit] ?? '').trim();
    return [
      {
        panel,
        sheet,
        system,
        systemText,
        circuit,
        description,
        tag: tagFromDescription(description),
        breaker: num(r[col.breaker]),
        poles,
        wireText,
        conductor: wireText ? phaseConductor(wireText) : null,
        source: {
          document: `${sheet ? `${sheet} ` : ''}Panel ${panel} (${systemText})`,
          location: `circuit ${circuit}`,
          text: head
            .map((h, k) => [h.trim(), (r[k] ?? '').trim()] as const)
            .filter(([h, v]) => h && v && !/^(panel|sheet|system)$/i.test(h))
            .map(([h, v]) => `${h}: ${v}`)
            .join(' · '),
        },
      } satisfies Circuit,
    ];
  });
}
