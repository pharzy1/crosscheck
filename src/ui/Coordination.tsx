import { useState } from 'react';
import type { CoordinationRow, Finding, FindingCode, Severity } from '../core/types.ts';
import { SourceCard } from './Evidence.tsx';

// Findings are conflicts between documents to verify, not verdicts on the engineer's design.
const SEVERITY_LABEL: Record<Severity, string> = { 'must-fix': 'Conflict', check: 'Verify', info: 'Note' };
const RANK: Record<Severity, number> = { 'must-fix': 0, check: 1, info: 2 };

export function worst(findings: Finding[]): Severity | null {
  return findings.reduce<Severity | null>((w, f) => (w === null || RANK[f.severity] < RANK[w] ? f.severity : w), null);
}

export function SeverityBadge({ severity }: { severity: Severity | null }) {
  if (!severity) return <span className="badge badge-ok">Coordinated</span>;
  return <span className={`badge badge-${severity}`}>{SEVERITY_LABEL[severity]}</span>;
}

function needs(r: CoordinationRow): string {
  const e = r.equipment;
  return e ? `${e.voltsText} V ${e.phase}φ · MCA ${e.mca ?? '—'} · MOCP ${e.mocp ?? '—'}` : 'Not on the mechanical schedule';
}

function feed(r: CoordinationRow): string {
  const c = r.circuit;
  return c ? `${c.panel}-${c.circuit} · ${c.systemText.replace(/\s+\d?PH.*$/i, '')} · ${c.breaker} A/${c.poles}P${c.wireText ? ` · ${c.wireText}` : ''}` : 'No circuit on any panel';
}

export function CoordinationTable({
  rows,
  selected,
  onSelect,
}: {
  rows: CoordinationRow[];
  selected: string | null;
  onSelect: (tag: string) => void;
}) {
  const [problemsOnly, setProblemsOnly] = useState(false);
  const sorted = [...rows].sort((a, b) => (RANK[worst(a.findings) ?? 'info'] + (a.findings.length ? 0 : 3)) - (RANK[worst(b.findings) ?? 'info'] + (b.findings.length ? 0 : 3)));
  const shown = problemsOnly ? sorted.filter((r) => r.findings.length > 0) : sorted;
  return (
    <section className="panel" aria-labelledby="coord-h">
      <div className="panel-head">
        <h2 id="coord-h">Equipment vs. panel schedules</h2>
        <label className="check">
          <input type="checkbox" checked={problemsOnly} onChange={(e) => setProblemsOnly(e.target.checked)} />
          Problems only
        </label>
      </div>
      <div className="table-scroll">
        <table className="coord">
          <thead>
            <tr>
              <th scope="col">Tag</th>
              <th scope="col">Mechanical schedule says</th>
              <th scope="col">Panel schedule feeds it with</th>
              <th scope="col">Result</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.tag} className={selected === r.tag ? 'is-selected' : undefined}>
                <th scope="row">
                  <button type="button" className="row-button" aria-pressed={selected === r.tag} onClick={() => onSelect(r.tag)}>
                    {r.tag}
                    <span className="row-sub">{r.equipment?.description ?? r.circuit?.description}</span>
                  </button>
                </th>
                <td className="mono">{needs(r)}</td>
                <td className="mono">{feed(r)}</td>
                <td>
                  <SeverityBadge severity={worst(r.findings)} />
                  {r.findings.length > 0 && <span className="row-title">{r.findings[0]!.title}</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/** Which values each kind of finding rests on, as named on the extracted schedule rows. */
const FOCUS: Record<FindingCode, { equipment: string[]; circuit: string[] }> = {
  unfed_equipment: { equipment: ['Tag'], circuit: [] },
  orphan_circuit: { equipment: [], circuit: ['Description'] },
  tag_variant: { equipment: ['Tag'], circuit: ['Description'] },
  voltage_mismatch: { equipment: ['Volts'], circuit: ['Poles'] },
  phase_mismatch: { equipment: ['Volts'], circuit: ['Poles'] },
  breaker_exceeds_mocp: { equipment: ['MOCP'], circuit: ['Breaker'] },
  breaker_below_mca: { equipment: ['MCA'], circuit: ['Breaker'] },
  conductor_undersized: { equipment: ['MCA'], circuit: ['Wire'] },
  conductor_unknown: { equipment: [], circuit: ['Wire'] },
  shared_breaker_exceeds_mocp: { equipment: ['MOCP'], circuit: ['Breaker', 'Description'] },
  grouped_fused: { equipment: ['MOCP'], circuit: ['Breaker', 'Description'] },
  reused_branch_circuit: { equipment: [], circuit: ['Breaker', 'Description'] },
  possible_match: { equipment: ['Tag'], circuit: ['Description'] },
  no_panel_schedules: { equipment: [], circuit: [] },
};

export type ShowSheet = (which: 'equipment' | 'circuit', focus: string[], label: string) => void;

export function RowDetail({ row, onShowSheet, onSheet }: { row: CoordinationRow; onShowSheet?: ShowSheet; onSheet?: { equipment: boolean; circuit: boolean } }) {
  const codes = row.findings.map((f) => f.code);
  const focus = (which: 'equipment' | 'circuit') => [...new Set(codes.flatMap((c) => FOCUS[c][which]))];
  return (
    <div className="detail">
      <p className="eyebrow">Selected</p>
      <h3>
        {row.tag} <span className="muted">{row.equipment?.description ?? row.circuit?.description}</span>
      </h3>
      {row.findings.length === 0 ? (
        <p className="ok-text">Voltage, phase, breaker and conductors all agree with the nameplate.</p>
      ) : (
        <ul className="findings">
          {row.findings.map((f) => (
            <li key={f.id} className={`finding finding-${f.severity}`}>
              <SeverityBadge severity={f.severity} />
              <strong>{f.title}</strong>
              <p>{f.detail}</p>
            </li>
          ))}
        </ul>
      )}
      <div className="sources">
        {row.equipment ? (
          <SourceCard
            label="Mechanical"
            source={row.equipment.source}
            codes={codes}
            onShow={onShowSheet && onSheet?.equipment ? () => onShowSheet('equipment', focus('equipment'), `${row.tag} on the equipment schedule`) : undefined}
          />
        ) : (
          <p className="source source-missing">Not on the mechanical schedule.</p>
        )}
        {row.circuit ? (
          <SourceCard
            label="Electrical"
            source={row.circuit.source}
            codes={codes}
            onShow={onShowSheet && onSheet?.circuit ? () => onShowSheet('circuit', focus('circuit'), `Panel ${row.circuit!.panel} circuit ${row.circuit!.circuit}`) : undefined}
          />
        ) : (
          <p className="source source-missing">No panel schedule has a circuit for {row.tag}.</p>
        )}
      </div>
    </div>
  );
}
