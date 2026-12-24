import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { DownloadButton } from './DownloadButton';

const COPY_LABELS = { ready: 'Copy', copied: 'Copied', blocked: 'Copying is blocked. Select the text instead' };

export function AkashFile({ sdl, project }: { sdl: string; project: string }) {
  const [copyState, setCopyState] = useState<keyof typeof COPY_LABELS>('ready');

  async function copy() {
    try {
      await navigator.clipboard.writeText(sdl);
      setCopyState('copied');
    } catch {
      setCopyState('blocked'); // no permission, or the page is not on https
    }
  }

  return (
    <div className="stack-sm">
      <div className="row-between">
        <p className="field-hint">
          The request LEMNIS would publish on Akash, with your price limits in it.
        </p>
        <div className="row-wrap">
          <button type="button" className="btn btn-secondary btn-sm" onClick={copy}>
            {copyState === 'copied' ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
            <span role="status">{COPY_LABELS[copyState]}</span>
          </button>
          <DownloadButton filename={`${project}.sdl.yaml`} content={sdl} />
        </div>
      </div>
      <pre className="code-block" tabIndex={0} aria-label="File for Akash">
        {sdl}
      </pre>
    </div>
  );
}
