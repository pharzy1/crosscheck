import { canonicalTag } from './schedules.ts';
import type { Finding, ResponsibilityCell, UnclearSentence } from './types.ts';

export interface Truth {
  findings: { tag: string; code: string }[];
  responsibility: { item: string; role: string; status: string }[];
  unclear: { section: string; item: string }[];
}

export interface EvalReport {
  findingsExpected: number;
  findingsCaught: number;
  falseFindings: number;
  responsibilityExpected: number;
  responsibilityCorrect: number;
  unclearExpected: number;
  unclearCaught: number;
  falseUnclear: number;
  mistakes: string[];
}

/** Score the checker against hand labels: every planted problem found, nothing else reported. */
export function evaluate(findings: Finding[], cells: ResponsibilityCell[], unclear: UnclearSentence[], truth: Truth): EvalReport {
  const mistakes: string[] = [];
  const got = new Set(findings.map((f) => `${canonicalTag(f.tag)}#${f.code}`));
  const want = new Set(truth.findings.map((f) => `${canonicalTag(f.tag)}#${f.code}`));
  let caught = 0;
  for (const w of want) {
    if (got.has(w)) caught++;
    else mistakes.push(`missed ${w.replace('#', ' ')}`);
  }
  let falseFindings = 0;
  for (const g of got) {
    if (!want.has(g)) {
      falseFindings++;
      mistakes.push(`false alarm ${g.replace('#', ' ')}`);
    }
  }

  const byKey = new Map(cells.map((c) => [`${c.item}#${c.role}`, c.status]));
  let correct = 0;
  for (const r of truth.responsibility) {
    const status = byKey.get(`${r.item}#${r.role}`);
    if (status === r.status) correct++;
    else mistakes.push(`${r.item} (${r.role}): expected ${r.status}, got ${status ?? 'nothing'}`);
  }
  for (const c of cells) {
    if (!truth.responsibility.some((r) => r.item === c.item && r.role === c.role)) mistakes.push(`unexpected ${c.item} (${c.role}) ${c.status}`);
  }

  const gotUnclear = new Set(unclear.map((u) => `${u.section}#${u.item}`));
  const wantUnclear = new Set(truth.unclear.map((u) => `${u.section}#${u.item}`));
  let unclearCaught = 0;
  for (const w of wantUnclear) {
    if (gotUnclear.has(w)) unclearCaught++;
    else mistakes.push(`missed unclear sentence ${w}`);
  }
  let falseUnclear = 0;
  for (const g of gotUnclear) {
    if (!wantUnclear.has(g)) {
      falseUnclear++;
      mistakes.push(`flagged a clear sentence as unclear: ${g}`);
    }
  }

  return {
    findingsExpected: want.size,
    findingsCaught: caught,
    falseFindings,
    responsibilityExpected: truth.responsibility.length,
    responsibilityCorrect: correct,
    unclearExpected: wantUnclear.size,
    unclearCaught,
    falseUnclear,
    mistakes,
  };
}
