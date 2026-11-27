import { InputFormatError, locateColumns } from './csv.ts';
import { parseSystem, phaseConductor } from './electrical.ts';
import type { Circuit, Equipment } from './types.ts';

/**
 * An equipment tag: a letter prefix, then hyphenated segments with at least
 * one digit. RTU-1, EF1, VAV-2-01, FC-A-1, CU-A1, BCC-D-2. Real schedules
 * also carry typos such as "BCC-D--2", which canonicalTag repairs.
 */
const TAG = /^([A-Z]{1,5})-*([A-Z0-9]+(?:-+[A-Z0-9]+)*)$/;
const isTag = (t: string) => TAG.test(t) && /\d/.test(t);

/** Canonical form of a tag, so "EF1", "EF-1", "ef-1" and "BCC-D--2"/"BCC-D-2" compare equal. */
export function canonicalTag(tag: string): string {
  const t = tag.trim().toUpperCase().replace(/\s+/g, '');
  const m = TAG.exec(t);
  return m && /\d/.test(t) ? `${m[1]}-${m[2]!.replace(/-+/g, '-')}` : t;
}

/** The equipment tag a panel circuit names, when its description starts with one ("P-1 VFD" → "P-1"). */
export function tagFromDescription(description: string): string | null {
  const first = description.trim().toUpperCase().split(/\s+/)[0] ?? '';
  return isTag(first) ? first : null;
}

/** Every tag a circuit names: "FC-D-6, FC-D-7, FC-D-8, FC-E-3" feeds four fan coils. */
export function tagsFromDescription(description: string): string[] {
  const parts = description.split(/\s*[,;&]\s*|\s+AND\s+/i);
  const tags = parts.map(tagFromDescription).filter((t): t is string => t !== null);
  // Only a list made entirely of tags is a grouped circuit; "RTU-1 AND CONTROLS" names one unit.
  return tags.length > 1 && tags.length === parts.filter((p) => p.trim()).length ? tags : tags.slice(0, 1);
}

/** "EF 3-01 EXHAUST" → "EF 3-01": a tag written with a space. Only trusted when it matches a scheduled tag. */
export function spacedTag(description: string): string | null {
  const [a = '', b = ''] = description.trim().toUpperCase().split(/\s+/);
  return /^[A-Z]{1,5}$/.test(a) && /^\d/.test(b) && isTag(a + b) ? `${a} ${b}` : null;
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
  rows.slice(header + 1).forEach((r) => {
    const tag = (r[col.tag] ?? '').trim();
    const voltsText = (r[col.volts] ?? '').trim();
    if (!tag || !voltsText) return;
    const phase = num(r[col.phase]) === 3 ? 3 : 1;
    // Some units (branch controllers, kW-rated heaters) carry no MCA or MOCP: keep them, skip those checks.
    const mca = num(r[col.mca]);
    const mocp = num(r[col.mocp]);
    const disc = col.disconnect >= 0 ? (r[col.disconnect] ?? '').toLowerCase() : '';
    const sheet = col.sheet >= 0 ? (r[col.sheet] ?? '').trim() : '';
    out.push({
      tag,
      description: col.description >= 0 ? (r[col.description] ?? '').trim() : '',
      areaServed: col.area >= 0 ? (r[col.area] ?? '').trim() : '',
      voltsText,
      phase,
      mca: Number.isFinite(mca) ? mca : null,
      mocp: Number.isFinite(mocp) ? mocp : null,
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
        tag: tagsFromDescription(description)[0] ?? null,
        tags: tagsFromDescription(description),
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
