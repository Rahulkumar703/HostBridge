import { z } from 'zod';

/**
 * State of the app update (F11, FR-22, ADR-0017). Main owns it; the page only shows it and asks
 * for the next step. The page never gives an address or a file: updates come only from the app's
 * own GitHub Releases feed that is fixed in the installer.
 */
export const updateStatusSchema = z.discriminatedUnion('state', [
  /** Updates are off in this run (not an installed app, or a test launch). Nothing is checked. */
  z.object({ state: z.literal('disabled') }),
  z.object({ state: z.literal('idle') }),
  z.object({ state: z.literal('checking') }),
  /** Checked: this is the newest version. `checkedAt` is epoch milliseconds. */
  z.object({ state: z.literal('up_to_date'), checkedAt: z.number().int().positive() }),
  /** A newer version exists and waits for the user to download it. */
  z.object({ state: z.literal('available'), version: z.string().max(40) }),
  z.object({
    state: z.literal('downloading'),
    version: z.string().max(40),
    percent: z.number().min(0).max(100),
  }),
  /** Downloaded. It installs when the user restarts, or the next time the app is closed. */
  z.object({ state: z.literal('downloaded'), version: z.string().max(40) }),
  /** A check or download failed. Short, plain message; never blocks anything else. */
  z.object({ state: z.literal('error'), message: z.string().max(200) }),
]);
export type UpdateStatus = z.infer<typeof updateStatusSchema>;

/** The page's calls to the updater. */
export interface UpdatesApi {
  getStatus(): Promise<UpdateStatus>;
  /** Looks for a newer version now. Resolves the status afterwards. */
  check(): Promise<UpdateStatus>;
  /** Downloads the version found by the last check. Does nothing in any other state. */
  download(): Promise<UpdateStatus>;
  /** Closes the app and installs the downloaded version. Does nothing unless one is downloaded. */
  install(): Promise<void>;
  /** Called on every status change. Returns an unsubscribe. */
  onStatus(listener: (status: UpdateStatus) => void): () => void;
}
