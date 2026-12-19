import { lt } from 'drizzle-orm';
import { DM_RETENTION_DAYS_DEFAULT } from '@hostbridge/shared';
import type { Database } from '../db/client';
import { dmMessages } from '../db/schema';

/** DM_RETENTION_DAYS (1..3650), default 365. A bad value falls back to the default. */
export function retentionDays(env: Record<string, string | undefined> = process.env): number {
  const raw = env['DM_RETENTION_DAYS'];
  if (raw === undefined || raw.trim() === '') return DM_RETENTION_DAYS_DEFAULT;
  const value = Number(raw);
  return Number.isInteger(value) && value >= 1 && value <= 3650 ? value : DM_RETENTION_DAYS_DEFAULT;
}

/** Deletes messages older than `days`. Returns how many were deleted. */
export async function purgeOldMessages(
  db: Database,
  days: number,
  now: Date = new Date(),
): Promise<number> {
  const cutoff = new Date(now.getTime() - days * 24 * 3600 * 1000);
  const deleted = await db
    .delete(dmMessages)
    .where(lt(dmMessages.createdAt, cutoff))
    .returning({ id: dmMessages.id });
  return deleted.length;
}
