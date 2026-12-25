import { useState } from 'react';
import { Check, Copy } from 'lucide-react';

const LABELS = { ready: 'Copy', copied: 'Copied', blocked: 'Copying is blocked. Select the text instead' };

/** `describedBy` is the ID of the heading that says what is copied, for pages with several of these. */
export function CopyButton({ text, describedBy }: { text: string; describedBy?: string }) {
  const [state, setState] = useState<keyof typeof LABELS>('ready');

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setState('copied');
    } catch {
      setState('blocked'); // no permission, or the page is not on https
    }
  }

  return (
    <>
      <button type="button" className="btn btn-secondary btn-sm" aria-describedby={describedBy} onClick={copy}>
        {state === 'copied' ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
        {LABELS[state]}
      </button>
      {/* Not inside the button: browsers give a button without a name to screen readers when its text is a live region. */}
      <span role="status" className="visually-hidden">
        {state !== 'ready' && LABELS[state]}
      </span>
    </>
  );
}
