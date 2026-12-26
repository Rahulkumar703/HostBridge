import { useId, useState } from 'react';
import { ArrowDownIcon, ExternalLinkIcon } from './Icons';

/**
 * How to get an AssemblyAI key, with a button that opens its page. Steps checked against the
 * official docs on 2026-12-07 (the source is in apps/desktop/src/main/external-links.ts).
 * The link goes through the typed bridge by id; it is a button, never an <a href>.
 */
const STEPS = [
  'Open the AssemblyAI dashboard and sign in or sign up.',
  'Go to Workspace, Manage, API Keys and choose Create New API Key.',
  'Copy the key and add it here with a name.',
];

export function GetKeyHelp() {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  return (
    <div className="text-sm text-muted">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        className="inline-flex items-center gap-1.5 rounded-field py-1 font-medium text-fg select-none active:scale-100! focus-visible:outline-2 focus-visible:outline-accent [&_svg]:size-4"
        onClick={() => setOpen((v) => !v)}
      >
        <span className={`inline-flex transition-transform ${open ? 'rotate-180' : ''}`}>
          <ArrowDownIcon />
        </span>
        How to get a key
      </button>
      <div id={panelId} hidden={!open}>
        <ol className="mt-1 list-decimal space-y-0.5 pl-5">
          {STEPS.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
        <p className="mt-1">New accounts get some free credit.</p>
        <button
          type="button"
          className="mt-1 inline-flex items-center gap-1.5 rounded-field py-1 text-left font-medium text-accent underline underline-offset-2 hover:brightness-125 focus-visible:outline-2 focus-visible:outline-accent [&_svg]:size-4"
          onClick={() =>
            void window.hostbridge.openExternalLink('get-assemblyai-key').catch(() => undefined)
          }
        >
          Get an AssemblyAI key
          <span className="sr-only"> (opens in your browser)</span>
          <ExternalLinkIcon />
        </button>
      </div>
    </div>
  );
}
