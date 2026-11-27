import { useState } from 'react';
import { rfiText, type Rfi } from '../core/rfi.ts';

async function copy(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export function RfiList({ rfis, project }: { rfis: Rfi[]; project: string }) {
  const [copied, setCopied] = useState<string | null>(null);
  const all = rfis.map((r) => rfiText(r, project)).join('\n\n---\n\n');

  const doCopy = async (key: string, text: string) => {
    setCopied((await copy(text)) ? key : `failed:${key}`);
    setTimeout(() => setCopied((c) => (c?.endsWith(key) ? null : c)), 2000);
  };

  const download = () => {
    const url = URL.createObjectURL(new Blob([all], { type: 'text/plain' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'pre-bid-rfis.txt';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  };

  return (
    <section className="panel" aria-labelledby="rfi-h">
      <div className="panel-head">
        <h2 id="rfi-h">Pre-bid RFIs ({rfis.length})</h2>
        <div className="row">
          <button type="button" className="btn btn-small" onClick={() => doCopy('all', all)}>
            {copied === 'all' ? 'Copied' : 'Copy all'}
          </button>
          <button type="button" className="btn btn-small" onClick={download}>
            Download .txt
          </button>
        </div>
      </div>
      <p className="sr-only" aria-live="polite">
        {copied?.startsWith('failed:') ? 'Copy failed. Select the text instead.' : copied ? 'Copied to the clipboard.' : ''}
      </p>
      <ol className="rfis">
        {rfis.map((r) => (
          <li key={r.number} className="rfi">
            <div className="rfi-head">
              <h3>
                <span className="mono">{r.number}</span> {r.subject}
              </h3>
              <button type="button" className="btn btn-small" onClick={() => doCopy(r.number, rfiText(r, project))}>
                {copied === r.number ? 'Copied' : 'Copy'}
              </button>
            </div>
            <ul className="refs">
              {r.references.map((x) => (
                <li key={x}>{x}</li>
              ))}
            </ul>
            <p>{r.question}</p>
            <p>
              <span className="eyebrow">Proposed resolution</span> {r.proposal}
            </p>
            <p className="bid-note">
              <span className="eyebrow">While you wait</span> {r.bidNote}
            </p>
          </li>
        ))}
      </ol>
    </section>
  );
}
