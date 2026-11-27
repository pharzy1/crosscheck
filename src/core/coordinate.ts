import { ampacity, checkBreaker, checkSupply } from './electrical.ts';
import { canonicalTag, spacedTag } from './schedules.ts';
import type { Circuit, CoordinationRow, Equipment, Finding, FindingCode, Severity } from './types.ts';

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
  const equipmentCircuits = circuits.filter((c) => c.tag);
  const byTag = new Map<string, Circuit[]>();
  for (const c of equipmentCircuits) {
    const k = canonicalTag(c.tag!);
    byTag.set(k, [...(byTag.get(k) ?? []), c]);
  }
  const matched = new Set<Circuit>();
  const rows: CoordinationRow[] = [];

  for (const eq of equipment) {
    const rowFindings: Finding[] = [];
    const push = (f: Finding) => rowFindings.push(f);
    const candidates = byTag.get(canonicalTag(eq.tag)) ?? [];
    const circuit = candidates[0] ?? null;
    if (!circuit) {
      push(
        add(
          'unfed_equipment',
          eq.tag,
          `${eq.tag} has no circuit`,
          `The mechanical schedule lists ${eq.tag} (${eq.description || 'equipment'}, ${eq.voltsText} V ${eq.phase === 3 ? 'three-phase' : 'single-phase'}, MCA ${eq.mca} A), but no panel schedule feeds it. Either a circuit is missing or the unit was removed.`,
          [eq.source],
        ),
      );
      rows.push({ tag: eq.tag, equipment: eq, circuit: null, findings: rowFindings });
      continue;
    }
    for (const c of candidates) matched.add(c);
    const ev = [eq.source, circuit.source];

    if (circuit.tag && circuit.tag !== eq.tag) {
      push(
        add(
          'tag_variant',
          eq.tag,
          `Panel ${circuit.panel} calls ${eq.tag} "${circuit.tag}"`,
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

    const breaker = checkBreaker(circuit.breaker, eq.mca, eq.mocp);
    if (breaker === 'exceeds_mocp') {
      push(
        add(
          'breaker_exceeds_mocp',
          eq.tag,
          `${eq.tag} breaker ${circuit.breaker} A exceeds its ${eq.mocp} A MOCP`,
          `The nameplate maximum overcurrent protection is ${eq.mocp} A, so the breaker may not be larger (NEC 440.22). Panel ${circuit.panel} shows ${circuit.breaker} A.`,
          ev,
        ),
      );
    } else if (breaker === 'below_mca') {
      push(
        add(
          'breaker_below_mca',
          eq.tag,
          `${eq.tag} breaker ${circuit.breaker} A is below its ${eq.mca} A MCA`,
          `A breaker smaller than the minimum circuit ampacity is likely to trip under normal load. The unit allows up to ${eq.mocp} A.`,
          ev,
        ),
      );
    }

    const amps = ampacity(circuit.conductor);
    if (circuit.conductor && amps === null) {
      push(add('conductor_unknown', eq.tag, `${eq.tag} conductor "${circuit.wireText}" not recognized`, 'Check the conductor size by hand.', ev));
    } else if (amps !== null && amps < eq.mca) {
      push(
        add(
          'conductor_undersized',
          eq.tag,
          `${eq.tag} conductors (${circuit.conductor}, ${amps} A) are below its ${eq.mca} A MCA`,
          `Copper ${circuit.conductor} is rated ${amps} A at 75 °C (NEC 310.16). The branch circuit must carry at least the nameplate MCA of ${eq.mca} A.`,
          ev,
        ),
      );
    }

    rows.push({ tag: eq.tag, equipment: eq, circuit, findings: rowFindings });
  }

  const known = new Set(equipment.map((e) => canonicalTag(e.tag)));
  for (const c of equipmentCircuits) {
    if (matched.has(c) || known.has(canonicalTag(c.tag!))) continue;
    const f = add(
      'orphan_circuit',
      c.tag!,
      `Panel ${c.panel} feeds ${c.tag}, which isn't on the mechanical schedule`,
      `Circuit ${c.circuit} (${c.breaker} A, ${c.poles}-pole) serves "${c.description}". The equipment may have been deleted or renamed; if so, the circuit is extra cost in the electrical bid.`,
      [c.source],
    );
    rows.push({ tag: c.tag!, equipment: null, circuit: c, findings: [f] });
  }

  findings.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);
  return { rows, findings, equipmentCount: equipment.length, circuitCount: equipmentCircuits.length };
}
