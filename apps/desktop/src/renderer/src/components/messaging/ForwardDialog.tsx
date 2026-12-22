import { useEffect, useRef, useState } from 'react';
import type { LocalMessage } from '@hostbridge/shared';
import type { DmStoreApi } from '../../messaging/dmStore';
import {
  ChatTargetPicker,
  sendSummary,
  targetConversation,
  wait,
  type Target,
} from '../ChatTargetPicker';
import { SendIcon } from '../Icons';
import { Dialog } from '../ui/Dialog';
import { inSendOrder } from './messageActions';

/**
 * Forward chosen messages to other chats. Same picker as "Share subtitles". Text goes as text and
 * subtitle cards as cards, oldest first, with a short pause between messages to one chat. One line
 * says which chats worked; chats that failed stay selected so you can try again.
 */
export function ForwardDialog({
  store,
  messages,
  onClose,
  onAllSent,
  pauseMs = 300,
}: {
  store: DmStoreApi;
  messages: readonly LocalMessage[];
  onClose(): void;
  /** Every chat got every message. */
  onAllSent?(): void;
  /** Pause between messages to one chat (tests use 0). */
  pauseMs?: number;
}) {
  const [picked, setPicked] = useState<Map<string, Target>>(new Map());
  const [running, setRunning] = useState(false);
  const [status, setStatus] = useState('');
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);

  async function send() {
    const targets = [...picked.values()];
    const ordered = inSendOrder(messages);
    setRunning(true);
    const sent: string[] = [];
    const failed: Target[] = [];
    for (const [i, target] of targets.entries()) {
      if (!live.current) return;
      setStatus(`Sending to ${target.name} (${i + 1} of ${targets.length})…`);
      let ok = true;
      try {
        const conversation = await targetConversation(store, target);
        for (const [n, m] of ordered.entries()) {
          if (n > 0) await wait(pauseMs);
          const done =
            m.kind === 'subtitle' && m.subtitle
              ? await store.sendCard(conversation, m.subtitle)
              : m.text
                ? await store.sendText(conversation, m.text)
                : false;
          if (!done) {
            ok = false;
            break;
          }
        }
      } catch {
        ok = false;
      }
      if (ok) sent.push(target.name);
      else failed.push(target);
    }
    if (!live.current) return;
    setRunning(false);
    setPicked(new Map(failed.map((t) => [t.key, t])));
    setStatus(sendSummary(sent, failed));
    if (failed.length === 0) onAllSent?.();
  }

  const count = picked.size;
  const failedNote = status.includes('Could not send');
  const many = messages.length === 1 ? 'message' : `${messages.length} messages`;

  return (
    <Dialog
      title="Forward"
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className="btn-secondary-glass btn-sm">
            Close
          </button>
          <button
            type="button"
            disabled={count === 0 || running}
            onClick={() => void send()}
            className="btn btn-primary btn-sm"
          >
            <SendIcon />
            {`Send to ${count} ${count === 1 ? 'chat' : 'chats'}`}
          </button>
        </>
      }
    >
      <div className="grid gap-3">
        <p className="text-sm text-muted">
          Forwarding {messages.length === 1 ? 'this message' : many}. Pick the chats to send to.
        </p>
        <ChatTargetPicker store={store} picked={picked} onChange={setPicked} disabled={running} />
        <p role="status" className={`text-sm ${failedNote ? 'text-danger' : 'text-muted'}`}>
          {status}
        </p>
      </div>
    </Dialog>
  );
}
