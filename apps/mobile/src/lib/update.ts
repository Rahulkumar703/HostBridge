import { z } from 'zod';

/** Where the app looks for new versions: the project's public GitHub releases (ADR-0024). */
export const GITHUB_OWNER = 'Rahulkumar703';
export const GITHUB_REPO = 'HostBridge';
/** Mobile releases use this tag prefix so they never mix with the desktop `v1.7.0` tags. */
export const MOBILE_TAG_PREFIX = 'mobile-v';
export const RELEASES_URL = `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/releases?per_page=30`;

const releaseSchema = z.object({
  tag_name: z.string().max(60),
  draft: z.boolean(),
  assets: z.array(
    z.object({
      name: z.string().max(200),
      size: z.number().int().nonnegative(),
      browser_download_url: z.string().max(500),
    }),
  ),
});

export interface AvailableUpdate {
  version: string;
  url: string;
  size: number;
}

/** "1.2.3" to [1,2,3]; null if it is not plain dotted numbers. */
export function parseVersion(text: string): number[] | null {
  if (!/^\d{1,4}(\.\d{1,4}){2}$/.test(text)) return null;
  return text.split('.').map(Number);
}

/** True when `candidate` is newer than `current`. Invalid input is never newer. */
export function isNewer(candidate: string, current: string): boolean {
  const a = parseVersion(candidate);
  const b = parseVersion(current);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) {
    if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0);
  }
  return false;
}

/**
 * The newest mobile release newer than `current` that has an APK, from the GitHub releases list.
 * Only `https://github.com/<owner>/<repo>/releases/download/` links of this project are accepted,
 * whatever the response says (the answer is data, not instructions).
 */
export function findUpdate(releasesJson: unknown, current: string): AvailableUpdate | null {
  const parsed = z.array(releaseSchema).safeParse(releasesJson);
  if (!parsed.success) return null;
  const base = `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}/releases/download/`;
  let best: AvailableUpdate | null = null;
  for (const release of parsed.data) {
    if (release.draft || !release.tag_name.startsWith(MOBILE_TAG_PREFIX)) continue;
    const version = release.tag_name.slice(MOBILE_TAG_PREFIX.length);
    if (!isNewer(version, current)) continue;
    if (best && !isNewer(version, best.version)) continue;
    const apk = release.assets.find(
      (a) =>
        a.name === `HostBridge-${version}.apk` &&
        a.browser_download_url.startsWith(`${base}${release.tag_name}/`),
    );
    if (apk) best = { version, url: apk.browser_download_url, size: apk.size };
  }
  return best;
}

export type UpdateState =
  | { state: 'idle' }
  | { state: 'checking' }
  | { state: 'up_to_date'; checkedAt: number }
  | { state: 'available'; update: AvailableUpdate }
  | { state: 'downloading'; update: AvailableUpdate; percent: number }
  | { state: 'ready'; update: AvailableUpdate; fileUri: string }
  | { state: 'error'; message: string };
