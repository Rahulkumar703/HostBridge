import type { ExternalLinkId } from '@hostbridge/shared';

/**
 * The only pages the UI can open in the default browser (by id). All https.
 * Verified 2026-12-07 against official docs:
 * - AssemblyAI: https://www.assemblyai.com/docs/faq/how-to-get-your-api-key (dashboard, Workspace > Manage > API Keys)
 */
export const EXTERNAL_LINKS: Record<ExternalLinkId, string> = {
  'get-assemblyai-key': 'https://www.assemblyai.com/dashboard/api-keys',
};

/** The https URL for an id, or null if it is not https (never expected). */
export function externalLinkUrl(id: ExternalLinkId): string | null {
  const url = EXTERNAL_LINKS[id];
  return new URL(url).protocol === 'https:' ? url : null;
}
