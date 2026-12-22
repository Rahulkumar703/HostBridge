// The pure message logic lives in @hostbridge/shared (dm-logic.ts) so the desktop app follows the
// same rules. This file only keeps the existing import path for the phone screens.
export {
  POLL_CHAT_MS,
  POLL_LIST_MS,
  SEARCH_DEBOUNCE_MS,
  buildRows,
  callInviteState,
  compareIds,
  confirmMessage,
  dayLabel,
  lastIncomingId,
  listTime,
  markFailed,
  markSending,
  maxMessageId,
  mergeConversations,
  mergeMessages,
  newClientId,
  nextPollDelay,
  pendingMessage,
  searchQuery,
  totalUnread,
  unreadLabel,
} from '@hostbridge/shared';
export type { CallInviteState, ChatRow, LocalMessage } from '@hostbridge/shared';
