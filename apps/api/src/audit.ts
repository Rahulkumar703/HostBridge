import { addressPrefix } from './client-address';
import type { Database } from './db/client';
import { auditEvents } from './db/schema';
import type { Logger } from './logger';

export interface AuditInput {
  event: string;
  actorIdentity?: string | null;
  roomId?: string | null;
  address?: string | null;
}

/** Records who did what. A failure to record is logged but never breaks the request. */
export async function audit(db: Database, logger: Logger, input: AuditInput): Promise<void> {
  // Every audited action is also a log line (no names, emails or codes).
  logger.info(
    {
      event: input.event,
      actor: input.actorIdentity ?? undefined,
      roomId: input.roomId ?? undefined,
    },
    'audit',
  );
  try {
    await db.insert(auditEvents).values({
      event: input.event,
      actorIdentity: input.actorIdentity ?? null,
      roomId: input.roomId ?? null,
      ipPrefix: addressPrefix(input.address ?? null),
    });
  } catch (error) {
    logger.error(
      { event: input.event, err: error instanceof Error ? error.message : 'unknown' },
      'audit write failed',
    );
  }
}
