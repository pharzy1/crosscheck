import { ampacity, checkBreaker, checkSupply, CONDUCTOR_NOTE, hasCompressor, mocpCitation } from './electrical.ts';
import { canonicalTag, spacedTag } from './schedules.ts';
import type { Circuit, CoordinationRow, Equipment, Finding, FindingCode, Severity } from './types.ts';

type Add = (code: FindingCode, tag: string, title: string, detail: string, evidence: Finding['evidence']) => Finding;

const SEVERITY: Record<FindingCode, Severity> = {
  unfed_equipment: 'must-fix',
  orphan_circuit: 'check',
  tag_variant: 'info',
  voltage_mismatch: 'must-fix',
  phase_mismatch: 'must-fix',
  breaker_exceeds_mocp: 'must-fix',
  breaker_below_mca: 'check',
  conductor_undersized: 'must-fix',
  conductor_unknown: 'info',
  shared_breaker_exceeds_mocp: 'check',
  possible_match: 'check',
  no_panel_schedules: 'info',
};

export const SEVERITY_ORDER: Record<Severity, number> = { 'must-fix': 0, check: 1, info: 2 };

export interface CoordinationResult {
  rows: CoordinationRow[];
  findings: Finding[];
  equipmentCount: number;
  circuitCount: number;
}

/**
 * Check the mechanical equipment schedule against the panel schedules: every
 * piece of equipment needs a circuit, every equipment circuit needs a piece of
 * equipment, and each circuit has to deliver the voltage and phase the
 * nameplate asks for, through a breaker between the unit's MCA and MOCP, on
 * conductors that carry at least the MCA.
 */
export function coordinate(equipment: Equipment[], circuits: Circuit[]): CoordinationResult {
  const findings: Finding[] = [];
  let seq = 0;
  const add = (code: FindingCode, tag: string, title: string, detail: string, evidence: Finding['evidence']): Finding => {
    const f: Finding = { id: `F${String(++seq).padStart(2, '0')}`, code, severity: SEVERITY[code], tag, title, detail, evidence };
    findings.push(f);
    return f;
  };

  // A circuit described "EF 3-01" names EF-3-01 when that tag is on the schedule.
  const scheduled = new Set(equipment.map((e) => canonicalTag(e.tag)));
  circuits = circuits.map((c) => {
    if (c.tag) return c;
    const spaced = spacedTag(c.description);
    return spaced && scheduled.has(canonicalTag(spaced.replace(' ', ''))) ? { ...c, tag: spaced } : c;
  });
  circuits = circuits.map((c) => (c.tag && c.tags.length === 0 ? { ...c, tags: [c.tag] } : c));
  const equipmentCircuits = circuits.filter((c) => c.tags.length > 0);
  const byTag = new Map<string, Circuit[]>();
  for (const c of equipmentCircuits) {
    for (const t of c.tags) {
      const k = canonicalTag(t);
      byTag.set(k, [...(byTag.get(k) ?? []), c]);
    }
  }
  const byCanon = new Map(equipment.map((e) => [canonicalTag(e.tag), e]));
  const rows: CoordinationRow[] = [];
  // With no circuit naming any unit, "no circuit" would fire on every unit: say once that the check couldn't run.
  const noPanels = equipmentCircuits.length === 0 && equipment.length > 0;
  if (noPanels) {
    add(
      'no_panel_schedules',
      'Panel schedules',
      'No panel schedules found; equipment-to-circuit checks skipped.',
      `None of the circuits read names a scheduled unit, so Crosscheck can't check circuits, breakers or conductors for the ${equipment.length} units on the equipment schedules. Add the electrical drawings, or the panel schedules as CSV or Excel. If the units reuse existing circuits described elsewhere, check those by hand.`,
      [],
    );
  }
  /** Findings about a grouped circuit as a whole, raised once and shown on every unit it feeds. */
  const shared = new Map<Circuit, Finding[]>();

  for (const eq of equipment) {
    const rowFindings: Finding[] = [];
    const push = (f: Finding) => rowFindings.push(f);
    const candidates = byTag.get(canonicalTag(eq.tag)) ?? [];
    const circuit = candidates[0] ?? null;
    if (!circuit && noPanels) {
      rows.push({ tag: eq.tag, equipment: eq, circuit: null, findings: rowFindings });
      continue;
    }
    if (!circuit) {
      const guess = likelyCircuit(eq, circuits);
      if (guess) {
        push(
          add(
            'possible_match',
            eq.tag,
            `No circuit names ${eq.tag}; panel ${guess.panel} circuit ${guess.circuit} "${guess.description}" may feed it`,
            `The panel schedules never mention ${eq.tag} (${eq.description || 'equipment'}), but an untagged circuit's description matches it. Confirm the circuit and ask for the tag on the panel schedule so the field and the checker can trace it.`,
            [eq.source, guess.source],
          ),
        );
        rows.push({ tag: eq.tag, equipment: eq, circuit: guess, findings: rowFindings });
        continue;
      }
      push(
        add(
          'unfed_equipment',
          eq.tag,
          `${eq.tag} has no circuit`,
          `The mechanical schedule lists ${eq.tag} (${eq.description || 'equipment'}, ${eq.voltsText} V ${eq.phase === 3 ? 'three-phase' : 'single-phase'}${eq.mca !== null ? `, MCA ${eq.mca} A` : ''}), but no panel schedule feeds it. Either a circuit is missing or the unit was removed.`,
          [eq.source],
        ),
      );
      rows.push({ tag: eq.tag, equipment: eq, circuit: null, findings: rowFindings });
      continue;
    }
    const ev = [eq.source, circuit.source];
    const written = circuit.tags.find((t) => canonicalTag(t) === canonicalTag(eq.tag)) ?? eq.tag;

    if (written !== eq.tag) {
      push(
        add(
          'tag_variant',
          eq.tag,
          `Panel ${circuit.panel} calls ${eq.tag} "${written}"`,
          `Matched by tag. The two schedules should use the same tag so field crews and the commissioning agent can find the circuit.`,
          ev,
        ),
      );
    }

    const supply = checkSupply(eq.voltsText, eq.phase, circuit.system, circuit.poles);
    if (!supply.voltageOk) {
      push(
        add(
          'voltage_mismatch',
          eq.tag,
          `${eq.tag} needs ${supply.needs}, circuit delivers ${supply.deliveredVolts ?? '?'} V`,
          `The unit is scheduled for ${supply.needs}. Panel ${circuit.panel} circuit ${circuit.circuit} provides ${supply.provides}. One of the two schedules is wrong, and it changes either the equipment order or the feeder.`,
          ev,
        ),
      );
    } else if (supply.marginal) {
      push(
        add(
          'voltage_mismatch',
          eq.tag,
          `${eq.tag} is rated ${eq.voltsText} V on a 208 V circuit`,
          `A 230 V-only unit on 208 V runs about 10% under its rating. Confirm a 208/230 V model or a different circuit.`,
          ev,
        ),
      );
    }
    if (!supply.phaseOk) {
      push(
        add(
          'phase_mismatch',
          eq.tag,
          `${eq.tag} is ${eq.phase === 3 ? 'three' : 'single'}-phase, circuit is ${circuit.poles}-pole`,
          `The unit is scheduled ${eq.phase === 3 ? 'three-phase' : 'single-phase'}; panel ${circuit.panel} circuit ${circuit.circuit} is a ${circuit.poles}-pole breaker on a ${circuit.system.phases}-phase panel.`,
          ev,
        ),
      );
    }

    if (circuit.tags.length > 1) {
      if (!shared.has(circuit)) shared.set(circuit, groupFindings(circuit, byCanon, add));
      for (const f of shared.get(circuit)!) push(f);
    } else {
      const breaker = checkBreaker(circuit.breaker, eq.mca, eq.mocp);
      if (breaker === 'exceeds_mocp') {
        push(
          add(
            'breaker_exceeds_mocp',
            eq.tag,
            `${eq.tag} breaker ${circuit.breaker} A exceeds its ${eq.mocp} A MOCP`,
            `The nameplate maximum overcurrent protection is ${eq.mocp} A; panel ${circuit.panel} shows a ${circuit.breaker} A breaker. A breaker above the nameplate MOCP is a likely conflict to resolve before bid (${mocpCitation(hasCompressor(`${eq.description} ${eq.remarks}`))}).`,
            ev,
          ),
        );
      } else if (breaker === 'below_mca') {
        push(
          add(
            'breaker_below_mca',
            eq.tag,
            `${eq.tag} breaker ${circuit.breaker} A is below its ${eq.mca} A MCA`,
            `A breaker smaller than the minimum circuit ampacity is likely to trip under normal load.${eq.mocp !== null ? ` The unit allows up to ${eq.mocp} A.` : ''}`,
            ev,
          ),
        );
      }

      const amps = ampacity(circuit.conductor);
      if (circuit.conductor && amps === null) {
        push(add('conductor_unknown', eq.tag, `${eq.tag} conductor "${circuit.wireText}" not recognized`, 'Check the conductor size by hand.', ev));
      } else if (amps !== null && eq.mca !== null && amps < eq.mca) {
        push(
          add(
            'conductor_undersized',
            eq.tag,
            `${eq.tag} conductors (${circuit.conductor}, ${amps} A) are below its ${eq.mca} A MCA`,
            `Copper ${circuit.conductor} is rated ${amps} A, below the nameplate MCA of ${eq.mca} A (${CONDUCTOR_NOTE}).`,
            ev,
          ),
        );
      }
    }

    rows.push({ tag: eq.tag, equipment: eq, circuit, findings: rowFindings });
  }

  for (const c of equipmentCircuits) {
    for (const t of c.tags) {
      if (byCanon.has(canonicalTag(t))) continue;
      const others = c.tags.filter((x) => x !== t);
      const f = add(
        'orphan_circuit',
        t,
        `Panel ${c.panel} feeds ${t}, which isn't on the mechanical schedule`,
        `Circuit ${c.circuit} (${c.breaker} A, ${c.poles}-pole) serves "${c.description}".${others.length ? ` It also feeds ${others.join(', ')}.` : ''} The equipment may have been deleted, renamed or mistyped; if it was deleted, the circuit is extra cost in the electrical bid.`,
        [c.source],
      );
      rows.push({ tag: t, equipment: null, circuit: c, findings: [f] });
    }
  }

  pairMislabels(findings);
  const merged = mergeRepeats(findings, rows);
  // Within a severity, lead with what changes equipment or protection, then missing feeds, then bookkeeping.
  const CODE_ORDER: FindingCode[] = ['breaker_exceeds_mocp', 'voltage_mismatch', 'phase_mismatch', 'conductor_undersized', 'unfed_equipment', 'breaker_below_mca', 'shared_breaker_exceeds_mocp', 'orphan_circuit', 'possible_match', 'tag_variant', 'conductor_unknown', 'no_panel_schedules'];
  merged.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || CODE_ORDER.indexOf(a.code) - CODE_ORDER.indexOf(b.code));
  return { rows, findings: merged, equipmentCount: equipment.length, circuitCount: equipmentCircuits.length };
}

/**
 * A grouped circuit (several fan coils on one breaker): the breaker must carry
 * the units' combined MCA, and a breaker above a unit's nameplate MOCP needs
 * the manufacturer's allowance or individual protection at each unit.
 */
function groupFindings(c: Circuit, byCanon: Map<string, Equipment>, add: Add): Finding[] {
  const units = c.tags.map((t) => byCanon.get(canonicalTag(t))).filter((e): e is Equipment => e !== undefined);
  if (units.length === 0) return [];
  const out: Finding[] = [];
  const label = `Panel ${c.panel} circuit ${c.circuit}`;
  const ev = [c.source, ...units.map((u) => u.source)];
  const totalMca = units.reduce((n, u) => n + (u.mca ?? 0), 0);
  const smallest = units.filter((u) => u.mocp !== null).sort((a, b) => a.mocp! - b.mocp!)[0];
  if (smallest && c.breaker > smallest.mocp!) {
    out.push(
      add(
        'shared_breaker_exceeds_mocp',
        units[0]!.tag,
        `${label}: confirm the manufacturer's installation instructions allow these ${c.tags.length} units (rated ${smallest.mocp} A MOCP) on a shared ${c.breaker} A breaker`,
        `${c.tags.join(', ')} share one ${c.breaker} A, ${c.poles}-pole breaker; each unit's nameplate lists ${smallest.mocp} A MOCP. Shared circuits can be acceptable where the manufacturer's instructions allow them. Question for the engineer: do they, or should each unit get its own protection? Combined MCA is ${Math.round(totalMca * 10) / 10} A. (${mocpCitation(units.some((u) => hasCompressor(`${u.description} ${u.remarks}`)))})`,
        ev,
      ),
    );
  }
  if (totalMca > 0 && c.breaker < totalMca) {
    out.push(
      add(
        'breaker_below_mca',
        units[0]!.tag,
        `${label}: ${c.breaker} A breaker is below the ${Math.round(totalMca * 10) / 10} A combined MCA of ${c.tags.join(', ')}`,
        `The units on this circuit need ${Math.round(totalMca * 10) / 10} A together; the breaker is likely to trip under normal load.`,
        ev,
      ),
    );
  }
  const amps = ampacity(c.conductor);
  if (amps !== null && totalMca > amps) {
    out.push(
      add(
        'conductor_undersized',
        units[0]!.tag,
        `${label}: conductors (${c.conductor}, ${amps} A) are below the ${Math.round(totalMca * 10) / 10} A combined MCA`,
        `Copper ${c.conductor} is rated ${amps} A, less than the units on this circuit need together (${CONDUCTOR_NOTE}).`,
        ev,
      ),
    );
  }
  return out;
}

const GENERIC = new Set(['PANEL', 'SPARE', 'SPACE', 'SHUNT', 'RELAY', 'LEVEL', 'FLOOR', 'LIGHTING', 'RECEPTACLE', 'RECEPTACLES', 'EXISTING', 'UNIT', 'UNITS', 'ROOF']);
const words = (s: string) => new Set((s.toUpperCase().match(/[A-Z]{5,}/g) ?? []).filter((w) => !GENERIC.has(w)).map((w) => w.replace(/S$/, '')));

/** An untagged circuit whose description shares a distinctive word with the unit's, e.g. "HEAT EXCHANGER EXHAUST/SUPPLY FANS" for an HX supply fan. */
function likelyCircuit(eq: Equipment, circuits: Circuit[]): Circuit | null {
  const mine = words(`${eq.description} ${eq.remarks}`);
  if (mine.size === 0) return null;
  for (const c of circuits) {
    if (c.tags.length > 0 || /SPARE|SPACE/i.test(c.description)) continue;
    for (const w of words(c.description)) if (mine.has(w)) return c;
  }
  return null;
}

const prefix = (tag: string) => canonicalTag(tag).split('-')[0];

/**
 * A unit with no circuit and a circuit for an unscheduled unit of the same
 * type are often one unit under two tags (FC-E-7 on the schedule, FC-D-8 on
 * the panel). Say so on both, so the RFI asks the right question.
 */
function pairMislabels(findings: Finding[]) {
  const unfed = findings.filter((f) => f.code === 'unfed_equipment');
  const orphans = findings.filter((f) => f.code === 'orphan_circuit');
  const used = new Set<Finding>();
  for (const o of orphans) {
    const match = unfed.find((u) => !used.has(u) && prefix(u.tag) === prefix(o.tag));
    if (!match) continue;
    used.add(match);
    o.detail += ` The mechanical schedule has ${match.tag} with no circuit; ${o.tag} may be ${match.tag} under the wrong tag.`;
    match.detail += ` Panel schedules feed ${o.tag}, which isn't scheduled; it may be this unit under the wrong tag.`;
  }
}

/**
 * The same question repeated across many circuits (on the Yavapai set, ten
 * reused 40 A breakers each feeding fan coils rated 15 A MOCP) is one
 * question for the engineer, not ten findings. Merge them into one, listing
 * every circuit, and show that one finding on every unit it covers.
 */
function mergeRepeats(findings: Finding[], rows: CoordinationRow[]): Finding[] {
  const groups = new Map<string, Finding[]>();
  for (const f of findings) {
    if (f.code !== 'shared_breaker_exceeds_mocp') continue;
    const m = /\(rated (\d+) A MOCP\) on a shared (\d+) A breaker/.exec(f.title);
    if (!m) continue;
    const k = `${m[2]}|${m[1]}`;
    groups.set(k, [...(groups.get(k) ?? []), f]);
  }
  const replaced = new Map<Finding, Finding>();
  for (const [k, fs] of groups) {
    if (fs.length < 2) continue;
    const [breaker, mocp] = k.split('|');
    const circuits = fs.map((f) => f.title.split(':')[0]!.replace(/^Panel /, ''));
    const head = fs[0]!;
    const at = head.detail.lastIndexOf('(NEC ');
    const cite = at >= 0 ? head.detail.slice(at + 1, -1) : '';
    head.title = `Confirm the manufacturer's installation instructions allow these units on a shared ${breaker} A breaker (${fs.length} circuits; units rated ${mocp} A MOCP)`;
    head.detail = `${circuits.join('; ')}. Each of these ${breaker} A breakers feeds a group of units whose nameplates list ${mocp} A MOCP. Shared circuits can be acceptable where the manufacturer's instructions allow them. Question for the engineer: do they, or should each unit get its own protection? One question covers all ${fs.length} circuits.${cite ? ` (${cite})` : ''}`;
    head.evidence = fs.flatMap((f) => f.evidence.slice(0, 1));
    for (const f of fs.slice(1)) replaced.set(f, head);
  }
  if (replaced.size === 0) return findings;
  for (const r of rows) r.findings = [...new Set(r.findings.map((f) => replaced.get(f) ?? f))];
  return findings.filter((f) => !replaced.has(f));
}
