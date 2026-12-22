import * as Application from 'expo-application';
import * as FileSystem from 'expo-file-system/legacy';
import * as IntentLauncher from 'expo-intent-launcher';
import { findUpdate, RELEASES_URL, type AvailableUpdate, type UpdateState } from './update';

export const APP_VERSION = Application.nativeApplicationVersion ?? '0.0.0';

/** Looks at the project's GitHub releases for a newer mobile APK. */
export async function checkForUpdate(): Promise<UpdateState> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    const response = await fetch(RELEASES_URL, {
      headers: { Accept: 'application/vnd.github+json' },
      signal: controller.signal,
    }).finally(() => clearTimeout(timer));
    if (!response.ok) return { state: 'error', message: 'Could not check for updates.' };
    const update = findUpdate(await response.json(), APP_VERSION);
    return update ? { state: 'available', update } : { state: 'up_to_date', checkedAt: Date.now() };
  } catch {
    return { state: 'error', message: 'Could not reach GitHub. Check the internet connection.' };
  }
}

/** Downloads the APK to the app cache. Resolves the file address, or throws a short message. */
export async function downloadUpdate(
  update: AvailableUpdate,
  onPercent: (percent: number) => void,
): Promise<string> {
  const target = `${FileSystem.cacheDirectory ?? ''}HostBridge-${update.version}.apk`;
  await FileSystem.deleteAsync(target, { idempotent: true });
  const download = FileSystem.createDownloadResumable(update.url, target, {}, (p) => {
    if (p.totalBytesExpectedToWrite > 0) {
      onPercent(Math.round((p.totalBytesWritten / p.totalBytesExpectedToWrite) * 100));
    }
  });
  const result = await download.downloadAsync();
  if (!result || result.status !== 200) throw new Error('Download failed.');
  const info = await FileSystem.getInfoAsync(target);
  if (!info.exists || (update.size > 0 && info.size !== update.size)) {
    await FileSystem.deleteAsync(target, { idempotent: true });
    throw new Error('The downloaded file is incomplete. Try again.');
  }
  return target;
}

/**
 * Opens Android's installer for the downloaded APK. Android itself checks that the new APK is
 * signed by the same key as the installed app, so a file from anyone else cannot replace it.
 */
export async function installUpdate(fileUri: string): Promise<void> {
  const data = await FileSystem.getContentUriAsync(fileUri);
  await IntentLauncher.startActivityAsync('android.intent.action.VIEW', {
    data,
    flags: 1, // FLAG_GRANT_READ_URI_PERMISSION
    type: 'application/vnd.android.package-archive',
  });
}
