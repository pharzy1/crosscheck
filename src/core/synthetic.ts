import type { BidSet } from './analyze.ts';
import { COPPER_75C_AMPACITY } from './electrical.ts';
import type { FindingCode } from './types.ts';

/**
 * A generated high-rise bid set for testing at scale: hundreds of units on
 * dozens of panels, every circuit sized correctly, then a known number of
 * each error planted at random. Because the generator knows exactly what it
 * planted, the checker's accuracy can be measured rather than eyeballed.
 */

const STANDARD = [15, 20, 25, 30, 35, 40, 45, 50, 60, 70, 80, 90, 100, 110, 125, 150, 175, 200];
const WIRES = ['#14', '#12', '#10', '#8', '#6', '#4', '#3', '#2', '#1', '1/0', '2/0', '3/0'];

function rng(seed: number) {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const atLeast = (x: number) => STANDARD.find((s) => s >= x) ?? 200;
const wireFor = (mca: number) => WIRES.slice(1).find((w) => COPPER_75C_AMPACITY[w]! >= mca)!;

interface Unit {
  tag: string;
  description: string;
  area: string;
  volts: string;
  phase: 1 | 3;
  mca: number;
  mocp: number;
  rating: string;
  disconnect: 'Separate' | 'Unit-mounted';
  remarks: string;
  sheet: string;
}

interface Ckt {
  panel: string;
  sheet: string;
  system: string;
  description: string;
  breaker: number;
  poles: 1 | 2 | 3;
  wire: string;
  load: number;
  unit: Unit | null;
}

export interface GeneratedProject {
  set: Omit<BidSet, 'specs'>;
  truth: { tag: string; code: FindingCode }[];
  units: number;
  panels: number;
}

const SYS_480 = '480Y/277V 3PH 4W';
const SYS_208 = '208Y/120V 3PH 4W';

/** Generate a `floors`-story building with `perType` planted errors of each kind. Same seed, same project. */
export function generateProject(seed = 7, floors = 12, perType = 4): GeneratedProject {
  const r = rng(seed);
  const pick = (lo: number, hi: number) => Math.round((lo + r() * (hi - lo)) * 10) / 10;
  const units: Unit[] = [];
  const circuits: Ckt[] = [];
  const unitCircuit = new Map<Unit, Ckt>();

  const feed = (u: Unit, panel: string, sheet: string, system: string, poles: 1 | 2 | 3) => {
    const c: Ckt = {
      panel,
      sheet,
      system,
      description: u.tag,
      breaker: u.mocp,
      poles,
      wire: `${poles === 1 ? '' : poles}${wireFor(u.mca)}, #12G`,
      load: Math.round(u.mca * (system === SYS_480 ? (poles === 1 ? 0.277 : 0.83) : poles === 1 ? 0.12 : 0.36) * 10) / 10,
      unit: u,
    };
    circuits.push(c);
    unitCircuit.set(u, c);
  };

  for (let f = 2; f <= floors + 1; f++) {
    const sheet = `M-6${String(f).padStart(2, '0')}`;
    for (let i = 1; i <= 16; i++) {
      const kw = pick(2, 7);
      const mca = Math.round(((kw * 1000) / 277) * 1.25 * 10) / 10;
      const u: Unit = { tag: `VAV-${f}-${String(i).padStart(2, '0')}`, description: 'VAV box with electric reheat', area: `Level ${f}`, volts: '277', phase: 1, mca, mocp: atLeast(mca), rating: `${kw} kW`, disconnect: 'Unit-mounted', remarks: '', sheet };
      units.push(u);
      feed(u, `H${f}`, `E-6${String(f).padStart(2, '0')}`, SYS_480, 1);
    }
    for (let i = 1; i <= 3; i++) {
      const fcu: Unit = { tag: `FCU-${f}-${String(i).padStart(2, '0')}`, description: 'Fan coil unit', area: `Level ${f} IDF`, volts: '115', phase: 1, mca: pick(1.5, 6), mocp: 15, rating: '1/6 HP', disconnect: 'Unit-mounted', remarks: '', sheet };
      const ef: Unit = { tag: `EF-${f}-${String(i).padStart(2, '0')}`, description: 'Toilet exhaust fan', area: `Level ${f} toilets`, volts: '115', phase: 1, mca: pick(2, 8), mocp: 15, rating: '1/4 HP', disconnect: 'Unit-mounted', remarks: '', sheet };
      for (const u of [fcu, ef]) {
        units.push(u);
        feed(u, `L${f}`, `E-6${String(f).padStart(2, '0')}`, SYS_208, 1);
      }
    }
  }

  const roof: { prefix: string; n: number; description: string; volts: string; lo: number; hi: number; vfd: boolean }[] = [
    { prefix: 'RTU', n: 8, description: 'Rooftop unit', volts: '460', lo: 25, hi: 70, vfd: false },
    { prefix: 'AHU', n: 4, description: 'Air handling unit', volts: '460', lo: 40, hi: 95, vfd: true },
    { prefix: 'EF', n: 6, description: 'Roof exhaust fan', volts: '460', lo: 3, hi: 12, vfd: true },
    { prefix: 'P', n: 6, description: 'Hot water pump', volts: '460', lo: 8, hi: 30, vfd: true },
    { prefix: 'CU', n: 4, description: 'Condensing unit', volts: '208', lo: 18, hi: 45, vfd: false },
  ];
  let roofCount = 0;
  for (const t of roof) {
    for (let i = 1; i <= t.n; i++) {
      const mca = pick(t.lo, t.hi);
      const u: Unit = {
        tag: `${t.prefix}-R${i}`.replace('-R', '-'),
        description: t.description,
        area: 'Roof',
        volts: t.volts,
        phase: 3,
        mca,
        mocp: atLeast(mca * 1.4),
        rating: '',
        disconnect: 'Separate',
        remarks: t.vfd ? 'On VFD' : '',
        sheet: 'M-701',
      };
      units.push(u);
      const panel = t.volts === '208' ? 'RL1' : `RH${1 + Math.floor(roofCount++ / 9)}`;
      feed(u, panel, 'E-701', t.volts === '208' ? SYS_208 : SYS_480, 3);
    }
  }

  // Plant errors on distinct units.
  const truth: { tag: string; code: FindingCode }[] = [];
  const used = new Set<Unit>();
  const choose = (eligible: (u: Unit) => boolean): Unit[] => {
    const pool = units.filter((u) => !used.has(u) && eligible(u));
    const out: Unit[] = [];
    while (out.length < perType && pool.length > 0) {
      const u = pool.splice(Math.floor(r() * pool.length), 1)[0]!;
      used.add(u);
      out.push(u);
    }
    return out;
  };

  for (const u of choose((x) => x.mocp < 200)) {
    unitCircuit.get(u)!.breaker = STANDARD.find((s) => s > u.mocp)!;
    truth.push({ tag: u.tag, code: 'breaker_exceeds_mocp' });
  }
  for (const u of choose((x) => x.mca > 15.5)) {
    unitCircuit.get(u)!.breaker = [...STANDARD].reverse().find((s) => s < u.mca)!;
    truth.push({ tag: u.tag, code: 'breaker_below_mca' });
  }
  for (const u of choose((x) => wireFor(x.mca) !== '#12' || x.mca > 20)) {
    const c = unitCircuit.get(u)!;
    const smaller = WIRES[WIRES.indexOf(wireFor(u.mca)) - 1]!;
    c.wire = c.wire.replace(wireFor(u.mca), smaller);
    truth.push({ tag: u.tag, code: 'conductor_undersized' });
  }
  for (const u of choose((x) => x.volts === '115')) {
    const c = unitCircuit.get(u)!;
    c.poles = 2;
    c.wire = `2${c.wire}`;
    truth.push({ tag: u.tag, code: 'voltage_mismatch' });
  }
  for (const u of choose((x) => /^VAV-|^FCU-|^EF-\d+-/.test(x.tag))) {
    unitCircuit.get(u)!.description = r() < 0.5 ? u.tag.replace('-', '') : u.tag.replace('-', ' ');
    truth.push({ tag: u.tag, code: 'tag_variant' });
  }
  for (const u of choose(() => true)) {
    circuits.splice(circuits.indexOf(unitCircuit.get(u)!), 1);
    truth.push({ tag: u.tag, code: 'unfed_equipment' });
  }
  for (let i = 0; i < perType; i++) {
    const tag = `RTU-${20 + i}`;
    circuits.push({ panel: 'RH1', sheet: 'E-701', system: SYS_480, description: tag, breaker: 40, poles: 3, wire: '3#8, #10G', load: 24, unit: null });
    truth.push({ tag, code: 'orphan_circuit' });
  }

  // Real schedules are written by different people: vary the formatting the way they do.
  const variant = <T,>(xs: T[]) => xs[Math.floor(r() * xs.length)]!;
  const systemText = new Map<string, string>();
  const systemOf = (c: Ckt) => {
    if (!systemText.has(c.panel)) {
      systemText.set(c.panel, c.system === SYS_480 ? variant([SYS_480, '480/277V, 3Ø, 4W', '480Y/277 V 3PH']) : variant([SYS_208, '208/120V, 3Ø, 4W', '208Y/120 V 3PH']));
    }
    return systemText.get(c.panel)!;
  };
  const wireText = (w: string) => {
    const m = /^(\d?)(#\d+|\d\/0), #12G$/.exec(w);
    if (!m) return w;
    const [, n, size] = m;
    return variant([w, `${n ? `${n} ` : ''}${size}, 1 #12 G`, `${n ? `${n}-` : ''}${size} & 1-#12G`]);
  };
  for (const c of circuits) {
    c.wire = wireText(c.wire);
    if (c.unit && c.description === c.unit.tag) {
      c.description = variant([c.description, c.description, `${c.description}${c.unit.remarks ? ' VFD' : c.unit.volts === '277' ? ' REHEAT' : ''}`]);
    }
  }
  const breakerText = (b: number, poles: number) => variant([String(b), `${b}A`, `${b}/${poles}`]);

  // Number circuits panel by panel the way panel schedules do: odd side, each pole taking a slot.
  const next = new Map<string, number>();
  const panelRows = circuits
    .sort((a, b) => a.panel.localeCompare(b.panel, 'en', { numeric: true }))
    .map((c) => {
      const n = next.get(c.panel) ?? 1;
      next.set(c.panel, n + 2 * c.poles);
      const slots = Array.from({ length: c.poles }, (_, k) => n + 2 * k).join('-');
      return [c.panel, c.sheet, systemOf(c), slots, c.description, breakerText(c.breaker, c.poles), String(c.poles), c.wire, String(c.load)];
    });

  const mechanical = [
    ['Tag', 'Description', 'Area Served', 'Volts', 'Phase', 'MCA', 'MOCP', 'HP / kW', 'Disconnect', 'Sheet', 'Remarks'],
    ...units.map((u) => [u.tag, u.description, u.area, u.volts, String(u.phase), u.mca.toFixed(1), String(u.mocp), u.rating, u.disconnect, u.sheet, u.remarks]),
  ];
  const panels = [['Panel', 'Sheet', 'System', 'Circuit', 'Description', 'Breaker (A)', 'Poles', 'Wire', 'Load (kVA)'], ...panelRows];
  return { set: { mechanical, panels }, truth, units: units.length, panels: next.size };
}
