import { useState } from 'react';
import { scopeLetterText, TRADES, type Carry, type ScopeLetter as Letter, type ScopeLine, type Trade } from '../core/scope.ts';
import { copyText, download } from './download.ts';

function Line({ line, n, onChoice }: { line: ScopeLine; n: number; onChoice: (key: string, v: Carry) => void }) {
  return (
    <li className={`scope-line scope-${line.kind}`} value={n}>
      <p>{line.text}</p>
      {line.choice && (
        <div className="segmented" role="group" aria-label="How this bid carries it">
          {(['include', 'exclude'] as const).map((v) => (
            <button key={v} type="button" aria-pressed={line.choice!.value === v} onClick={() => onChoice(line.choice!.key, v)}>
              {v === 'include' ? 'Include in price' : 'Exclude'}
            </button>
          ))}
        </div>
      )}
      <p className="scope-refs">
        {line.references.join(' · ')}
        {line.rfi && <span className="chip">{line.rfi}</span>}
      </p>
    </li>
  );
}

export function ScopeLetterView({
  letter,
  project,
  onTrade,
  onChoice,
}: {
  letter: Letter;
  project: string;
  onTrade: (t: Trade) => void;
  onChoice: (key: string, v: Carry) => void;
}) {
  const [copied, setCopied] = useState(false);
  const text = scopeLetterText(letter, project);
  const sections: [string, string, ScopeLine[]][] = [
    ['Inclusions', 'What the specifications assign to you, and only you.', letter.inclusions],
    ['Exclusions (by others)', 'What they assign to another trade. Saying so in writing keeps it from coming back to you.', letter.exclusions],
    ['Clarifications', 'Where the documents disagree or are silent. Choose how your price carries each disagreement.', letter.clarifications],
  ];
  let n = 1;
  return (
    <section className="panel" aria-labelledby="scope-h">
      <div className="panel-head">
        <div>
          <h2 id="scope-h">Scope letter</h2>
          <p className="hint">Inclusions, exclusions and clarifications for your bid, drafted from the same evidence as the RFIs.</p>
        </div>
        <div className="row">
          <label className="field-inline">
            <span>Bidding as</span>
            <select value={letter.trade} onChange={(e) => onTrade(e.target.value as Trade)}>
              {TRADES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className="btn btn-small"
            onClick={async () => {
              setCopied(await copyText(text));
              setTimeout(() => setCopied(false), 2000);
            }}
          >
            {copied ? 'Copied' : 'Copy letter'}
          </button>
          <button type="button" className="btn btn-small" onClick={() => download(`scope-letter-div-${letter.trade}.txt`, text)}>
            Download .txt
          </button>
        </div>
      </div>
      <p className="sr-only" aria-live="polite">
        {copied ? 'Scope letter copied.' : ''}
      </p>
      {sections.map(([title, hint, lines]) => {
        const start = n;
        n += lines.length;
        return (
          <div key={title} className="scope-section">
            <h3>
              {title} <span className="muted">({lines.length})</span>
            </h3>
            <p className="hint">{hint}</p>
            {lines.length === 0 ? (
              <p className="muted">None.</p>
            ) : (
              <ol className="scope-list" start={start}>
                {lines.map((l, i) => (
                  <Line key={i} line={l} n={start + i} onChoice={onChoice} />
                ))}
              </ol>
            )}
          </div>
        );
      })}
      <p className="hint">Draft for review. Confirm every line against the bid documents before submitting.</p>
    </section>
  );
}
