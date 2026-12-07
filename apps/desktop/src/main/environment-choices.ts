import { ENVIRONMENT_LABELS, type EnvironmentChoice } from '@hostbridge/shared';
import type { BakedEnvironment } from './environments';

/** The list the renderer sees: labels added, "Not set" kept as null. */
export function toChoices(list: readonly BakedEnvironment[]): EnvironmentChoice[] {
  return list.map((e) => ({
    id: e.id,
    label: ENVIRONMENT_LABELS[e.id],
    apiUrl: e.apiUrl,
    livekitUrl: e.livekitUrl,
    selectable: e.apiUrl !== null || e.livekitUrl !== null,
  }));
}
