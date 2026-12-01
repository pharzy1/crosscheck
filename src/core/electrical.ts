import type { PanelSystem } from './types.ts';

/**
 * Electrical rules for checking a mechanical nameplate against the circuit
 * that feeds it. Kept deliberately conservative: a rule only fires when the
 * numbers clearly disagree, and each one says what it is based on.
 */

/**
 * Allowable ampacity of copper conductors, 75 °C column of NEC Table 310.16.
 * Using this column assumes 75 °C-rated terminations (see NEC 110.14(C)).
 * The check compares it with the nameplate MCA. Code citations here are
 * pointers for a person to check, not statements of the code: verify them
 * against the edition adopted for the project.
 */
export const COPPER_75C_AMPACITY: Record<string, number> = {
  '#14': 20,
  '#12': 25,
  '#10': 35,
  '#8': 50,
  '#6': 65,
  '#4': 85,
  '#3': 100,
  '#2': 115,
  '#1': 130,
  '1/0': 150,
  '2/0': 175,
  '3/0': 200,
  '4/0': 230,
  '250': 255,
  '300': 285,
  '350': 310,
  '400': 335,
  '500': 380,
  '600': 420,
  '700': 460,
  '750': 475,
};

/** Read the phase conductor size from wire text such as "3#8, #10G", "#12, #12G", "4#4/0" or "3-250 kcmil". */
export function phaseConductor(wire: string): string | null {
  const t = wire.toUpperCase().replace(/\s+/g, ' ');
  const kcmil = /(\d{3})\s*(?:KCMIL|MCM)/.exec(t);
  if (kcmil) return kcmil[1]!;
  const aught = /#?\s*([1-4]\/0)/.exec(t);
  if (aught) return aught[1]!;
  const awg = /#\s*(\d{1,2})(?!\/)/.exec(t);
  return awg ? `#${awg[1]}` : null;
}

export function ampacity(conductor: string | null): number | null {
  return conductor ? (COPPER_75C_AMPACITY[conductor] ?? null) : null;
}

/** Parse a panel system such as "480Y/277V 3PH 4W", "208Y/120V 3PH 4W", "240/120V 1PH 3W" or "120/208 Wye 3-PH". */
export function parseSystem(text: string): PanelSystem | null {
  const t = text.toUpperCase();
  const m = /(\d{3})\s*Y?\s*\/\s*(\d{3})/.exec(t);
  const phases: 1 | 3 = /1\s*-?\s*PH|1Ø|SINGLE/.test(t) ? 1 : 3;
  // Engineers write it both ways round: 208Y/120 and 120/208. The higher figure is line to line.
  if (m) {
    const [a, b] = [Number(m[1]), Number(m[2])];
    return { lineToLine: Math.max(a, b), lineToNeutral: Math.min(a, b), phases };
  }
  const single = /(\d{3})\s*V/.exec(t);
  return single ? { lineToLine: Number(single[1]), lineToNeutral: null, phases } : null;
}

/** Nameplate voltages a unit accepts, from text such as "460", "208/230", "208-230" or "115". */
export function nameplateVolts(text: string): number[] {
  return [...text.matchAll(/\d{3}/g)].map((m) => Number(m[0]));
}

/**
 * Nominal system voltage each standard nameplate rating is meant for. Motor
 * nameplates are rated below the system voltage to allow for voltage drop:
 * 460 V motors run on 480 V systems, 200 V on 208 V, 115 V on 120 V.
 */
const NAMEPLATE_TO_SYSTEM: Record<number, number[]> = {
  115: [120],
  120: [120],
  200: [208],
  208: [208],
  230: [240],
  240: [240],
  265: [277],
  277: [277],
  460: [480],
  480: [480],
  575: [600],
  600: [600],
};

export interface SupplyCheck {
  /** The voltage the circuit actually delivers, e.g. 208 for a 2-pole breaker on 208Y/120. */
  deliveredVolts: number | null;
  voltageOk: boolean;
  phaseOk: boolean;
  /** Plain description of what the unit needs, e.g. "460 V three-phase (a 3-pole breaker on a 480 V system)". */
  needs: string;
  /** Plain description of what the circuit provides. */
  provides: string;
  /** Set when a 230 V-only unit sits on a 208 V system: it may run, but it should be confirmed. */
  marginal: boolean;
}

/** Voltage a breaker with this many poles delivers on this system. */
export function deliveredVolts(system: PanelSystem, poles: 1 | 2 | 3): number | null {
  if (poles === 1) return system.lineToNeutral;
  return system.lineToLine;
}

function phaseWord(phase: 1 | 3): string {
  return phase === 3 ? 'three-phase' : 'single-phase';
}

/** Does this circuit deliver what the nameplate asks for? */
export function checkSupply(voltsText: string, phase: 1 | 3, system: PanelSystem, poles: 1 | 2 | 3): SupplyCheck {
  const volts = nameplateVolts(voltsText);
  const delivered = deliveredVolts(system, poles);
  const accepted = new Set(volts.flatMap((v) => NAMEPLATE_TO_SYSTEM[v] ?? [v]));
  // A 208/230 V unit runs on 208 V; a 230 V-only unit on 208 V is 10% under and should be confirmed.
  const marginal = delivered === 208 && !accepted.has(208) && accepted.has(240);
  const voltageOk = delivered !== null && (accepted.has(delivered) || marginal);
  const circuitPhase: 1 | 3 = poles === 3 && system.phases === 3 ? 3 : 1;
  const phaseOk = phase === circuitPhase;
  const needs = `${voltsText} V ${phaseWord(phase)}`;
  const provides = delivered === null ? `${poles}-pole circuit` : `${delivered} V ${phaseWord(circuitPhase)} (${poles}-pole on ${system.lineToLine}${system.lineToNeutral ? `Y/${system.lineToNeutral}` : ''} V)`;
  return { deliveredVolts: delivered, voltageOk, phaseOk, needs, provides, marginal };
}

/** The breaker a unit needs: at least its MCA, at most the MOCP on its nameplate. See mocpCitation for what to cite. */
export function checkBreaker(breaker: number, mca: number | null, mocp: number | null): 'ok' | 'exceeds_mocp' | 'below_mca' {
  if (mocp !== null && breaker > mocp) return 'exceeds_mocp';
  if (mca !== null && breaker < mca) return 'below_mca';
  return 'ok';
}

/**
 * Does the schedule describe equipment containing a refrigerant
 * motor-compressor? Read from the unit's description, type and remarks, never
 * from its tag: condensing units, heat pumps, rooftop units, chillers,
 * packaged and DX units. A fan coil or air handler served by a remote
 * condensing unit is not one, even on a refrigerant system.
 */
export function hasCompressor(text: string): boolean {
  return /\b(compressors?|condensing\s+units?|condensers?|heat\s+pumps?|roof[-\s]?top\s+units?|RTUs?|chillers?|packaged|DX|air[-\s]conditioners?|split[-\s]system\s+outdoor)\b/i.test(text);
}

/**
 * What to cite when a breaker exceeds the nameplate MOCP. NEC Article 440
 * covers equipment containing a hermetic refrigerant motor-compressor, so
 * 440.22 is cited only for such units; every unit is to be installed per its
 * listing and labeling, 110.3(B). Pointers for a person to verify.
 */
export function mocpCitation(compressor: boolean): string {
  return `${compressor ? 'NEC 440.22 and 110.3(B)' : 'NEC 110.3(B)'}; verify against the adopted edition`;
}

/** The note every conductor finding carries about the ampacity column it uses. */
export const CONDUCTOR_NOTE = 'NEC Table 310.16, 75 °C column; this assumes 75 °C-rated terminations (see NEC 110.14(C)); verify against the adopted edition';
