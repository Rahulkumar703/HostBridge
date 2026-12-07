import type { ExternalLinkId } from '@hostbridge/shared';
import { useId, useState } from 'react';
import { ArrowDownIcon, ExternalLinkIcon } from './Icons';

/**
 * Step-by-step "how to get a key" help with a link button. Steps checked against each provider's
 * official docs on 2026-12-07 (see apps/desktop/src/main/external-links.ts for the sources).
 * The link goes through the typed bridge by id; it is a button, never an <a href>.
 */
export type KeyHelp = {
  linkId: ExternalLinkId;
  linkLabel: string;
  steps: readonly string[];
  note: string;
};

export const KEY_HELP = {
  gemini: {
    linkId: 'get-gemini-key',
    linkLabel: 'Get a Gemini key',
    steps: [
      'Open Google AI Studio and sign in with a Google account.',
      'Choose Create API key and pick or create a project.',
      'Copy the key and paste it below with a name.',
    ],
    note: 'Gemini has a free tier. Limits are per Google project, so keys from other accounts or projects add quota.',
  },
  groq: {
    linkId: 'get-groq-key',
    linkLabel: 'Get a Groq key',
    steps: [
      'Open the GroqCloud console and sign in.',
      'Go to API Keys and choose Create API Key.',
      'Copy the key and paste it below with a name.',
    ],
    note: 'Groq has a free plan. Limits are per organization, so keys from other accounts add quota.',
  },
  assemblyai: {
    linkId: 'get-assemblyai-key',
    linkLabel: 'Get an AssemblyAI key',
    steps: [
      'Open the AssemblyAI dashboard and sign in or sign up.',
      'Go to Workspace, Manage, API Keys and choose Create New API Key.',
      'Copy the key and paste it below with a name.',
    ],
    note: 'New accounts get some free credit. Keys from other accounts add credit.',
  },
} as const satisfies Record<string, KeyHelp>;

export function GetKeyHelp({ help }: { help: KeyHelp }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  return (
    <div className="text-xs text-muted">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        className="inline-flex items-center gap-1.5 rounded-field py-1 font-medium text-fg select-none active:scale-100! focus-visible:outline-2 focus-visible:outline-accent [&_svg]:size-4 [&_svg]:shrink-0"
        onClick={() => setOpen((v) => !v)}
      >
        <span className={`inline-flex transition-transform ${open ? 'rotate-180' : ''}`}>
          <ArrowDownIcon />
        </span>
        How to get a key
      </button>
      <div id={panelId} hidden={!open}>
        <ol className="mt-1 list-decimal space-y-0.5 pl-5">
          {help.steps.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
        <p className="mt-1">{help.note}</p>
        <button
          type="button"
          className="mt-1 inline-flex items-center gap-1.5 rounded-field py-1 text-left text-sm font-medium text-accent underline underline-offset-2 hover:brightness-125 focus-visible:outline-2 focus-visible:outline-accent [&_svg]:size-4 [&_svg]:shrink-0"
          onClick={() =>
            void window.hostbridge.openExternalLink(help.linkId).catch(() => undefined)
          }
        >
          {help.linkLabel}
          <span className="sr-only"> (opens in your browser)</span>
          <ExternalLinkIcon />
        </button>
      </div>
    </div>
  );
}
