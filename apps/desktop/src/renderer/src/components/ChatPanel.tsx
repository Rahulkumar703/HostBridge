import {
  memo,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useSyncExternalStore,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { CHAT_MAX_TEXT } from '@hostbridge/shared';
import { HistoryCodeContext } from '../hooks/historyCodeContext';
import type { ChatItem } from '../realtime/types';
import { formatClockIST } from '../realtime/meetingTime';
import type { ChatSource } from './chatSource';
import { emojiOnlyLook } from './emojiOnly';
import { CaptionsIcon, PaperclipIcon } from './ComposerIcons';
import { ComposerPopup } from './ComposerPopup';
import { EmojiGrid } from './EmojiPicker';
import { COMPOSER_BUTTON, COMPOSER_INPUT, COMPOSER_ROW } from './composerStyles';
import { CopyIcon, SendIcon, SmileIcon } from './Icons';
import { ContextMenuHost } from './ui/ContextMenu';
import { cardCopyText } from '../subtitles/subtitleCard';
import { SavedSubtitlesPicker, type SavedSubtitlesApi } from './SavedSubtitlesPicker';
import { Markdown } from './Markdown';
import { MessageInput } from './MessageInput';
import { useComposer } from './useComposer';
import { SubtitleCardView } from './messaging/SubtitleCardView';

/** The counter appears from this many characters on. */
const COUNTER_FROM = CHAT_MAX_TEXT - 200;
/** Closer than this to the bottom (pixels) counts as "reading the newest message". */
const STICK_PX = 24;

/**
 * Right-click, Shift+F10 or the "more" button on an in-call message: Copy only. In-call chat is
 * kept in memory and has no server id per message, so it cannot be deleted or forwarded from here
 * (forward and delete are in the Messages tab).
 */
function CopyMenu({
  local,
  text,
  who,
  children,
}: {
  local: boolean;
  text: string;
  who: string;
  children: ReactNode;
}) {
  return (
    <ContextMenuHost
      label="Message actions"
      moreLabel={`Actions for message from ${who}`}
      align={local ? 'end' : 'start'}
      moreFirst={local}
      className={`flex max-w-full items-end gap-1 ${local ? 'justify-end' : 'justify-start'}`}
      items={[
        {
          id: 'copy',
          label: 'Copy',
          icon: <CopyIcon />,
          onSelect: () => void window.hostbridge.copySubtitleText(text).catch(() => undefined),
        },
      ]}
    >
      {children}
    </ContextMenuHost>
  );
}

function Row({ item, ownerIdentity }: { item: ChatItem; ownerIdentity: string | null }) {
  if (item.kind === 'subtitle-card') {
    return (
      <li className={`flex flex-col gap-0.5 ${item.isLocal ? 'items-end' : 'items-start'}`}>
        <span className="flex gap-2 px-1 text-xs text-muted">
          <span>{item.isLocal ? 'You' : item.senderName}</span>
          <time dateTime={new Date(item.at).toISOString()}>{formatClockIST(item.at)}</time>
        </span>
        <CopyMenu
          local={item.isLocal}
          text={cardCopyText(item.card).text}
          who={item.isLocal ? 'you' : item.senderName}
        >
          <SubtitleCardView card={item.card} time={formatClockIST(item.at)} mine={item.isLocal} />
        </CopyMenu>
      </li>
    );
  }
  if (item.kind !== 'message') {
    let line: string;
    if (!('name' in item)) {
      line = `Chat ${item.kind === 'chat-closed' ? 'closed' : 'opened'} by the owner at ${formatClockIST(item.at)}`;
    } else if (item.kind === 'present') {
      line = `${item.name} is in the call`;
    } else if (item.kind === 'subtitles') {
      line = `${item.name} turned subtitles ${item.on ? 'on' : 'off'}${item.on && item.answers ? ' (AI answers are on)' : ''}${item.on && item.history ? " (subtitles are saved on the owner's PC)" : ''} at ${formatClockIST(item.at)}`;
    } else if (item.kind === 'started') {
      line = `Meeting started by ${item.name} at ${formatClockIST(item.at)}`;
    } else {
      line = `${item.name} ${item.kind} the call at ${formatClockIST(item.at)}`;
    }
    return <li className="px-2 text-center text-xs text-muted">{line}</li>;
  }
  // The tag comes from the sender's identity, never from the name they chose.
  const role = item.isLocal
    ? null
    : ownerIdentity !== null && item.senderId === ownerIdentity
      ? 'Owner'
      : item.senderId.startsWith('guest:')
        ? 'Guest'
        : null;
  const look = emojiOnlyLook(item.text);
  return (
    <li className={`flex flex-col gap-0.5 ${item.isLocal ? 'items-end' : 'items-start'}`}>
      <span className="flex gap-2 px-1 text-xs text-muted">
        <span>
          {item.isLocal ? 'You' : item.senderName}
          {role && <span className="sr-only">, {role.toLowerCase()}</span>}
        </span>
        {role && (
          <span aria-hidden className="pill-glass !gap-0 !px-1.5 !py-0 text-[0.65rem]">
            {role}
          </span>
        )}
        <time dateTime={new Date(item.at).toISOString()}>{formatClockIST(item.at)}</time>
      </span>
      <CopyMenu local={item.isLocal} text={item.text} who={item.isLocal ? 'you' : item.senderName}>
        <div
          data-emoji-only={look.count > 0 ? look.count : undefined}
          className={`max-w-full rounded-field border px-3 py-1.5 break-words ${
            look.count > 0
              ? `border-transparent ${look.sizeClass}`
              : `text-sm ${item.isLocal ? 'gold-glass text-accent-ink' : 'row-glass'}`
          } ${item.failed ? 'border-danger/60' : ''}`}
        >
          {look.count > 0 ? item.text : <Markdown text={item.text} chat />}
        </div>
      </CopyMenu>
      {item.failed && <span className="px-1 text-xs text-danger">Not sent</span>}
    </li>
  );
}

interface ChatPanelProps {
  chat: ChatSource;
  /** Rendered above the messages (the room code row). */
  header?: ReactNode;
  /** The room's owner can still chat while the chat is closed for others. */
  isOwner?: boolean;
  /** Owners only: the room code and the saved-history API, for the "Subtitles" tab of the attach popup. */
  historyCode?: string;
  history?: SavedSubtitlesApi;
}

function ChatPanelImpl({
  chat,
  header,
  isOwner = false,
  historyCode: ownerHistoryCode,
  history: ownerHistory,
}: ChatPanelProps) {
  // A person who joined from a direct call is not the owner but keeps history of that room too.
  const contextCode = useContext(HistoryCodeContext);
  const historyCode = ownerHistoryCode ?? contextCode ?? undefined;
  const history = ownerHistory ?? (contextCode ? window.hostbridge?.history : undefined);
  const { items, chatClosed, ownerIdentity, saving, note } = useSyncExternalStore(
    chat.subscribe,
    chat.getSnapshot,
  );
  const { text, setText, ref: input, insert, tooLong, input: box } = useComposer(CHAT_MAX_TEXT);
  const blocked = chatClosed && !isOwner;
  const list = useRef<HTMLUListElement>(null);
  const stick = useRef(true);

  // The panel being on screen is what "open" means (unread count stops while it is).
  useEffect(() => {
    chat.setOpen(true);
    return () => chat.setOpen(false);
  }, [chat]);

  useEffect(() => {
    if (!blocked) input.current?.focus();
  }, [blocked, input]);

  // Follow the newest message unless the reader scrolled up.
  useLayoutEffect(() => {
    const el = list.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [items]);

  function onScroll() {
    const el = list.current;
    if (el) stick.current = el.scrollHeight - el.scrollTop - el.clientHeight <= STICK_PX;
  }

  function send() {
    const value = text.trim();
    if (!value || blocked) return;
    setText('');
    stick.current = true;
    chat.send(value).catch(() => undefined); // a failure shows on the message as "Not sent"
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      send();
    }
  }

  return (
    <div className="relative flex min-h-0 flex-1 flex-col gap-2">
      {header}
      <ul
        ref={list}
        onScroll={onScroll}
        role="log"
        aria-live="polite"
        aria-label="Chat messages"
        className="flex min-h-0 flex-1 flex-col gap-2 overflow-x-hidden overflow-y-auto px-1.5 py-1 [scrollbar-width:thin]"
      >
        {items.length === 0 && <li className="m-auto text-sm text-muted">No messages yet.</li>}
        {items.map((item) => (
          <Row key={item.id} item={item} ownerIdentity={ownerIdentity} />
        ))}
      </ul>
      {
        <div className="relative flex shrink-0 flex-col gap-1">
          {saving !== undefined && (
            <p className="text-xs text-muted">
              {saving
                ? 'Messages from signed-in users are saved until the room closes.'
                : 'Guest messages are not saved.'}
            </p>
          )}
          {saving === false && items.some((i) => i.kind === 'subtitle-card') && (
            <p className="text-xs text-muted">Subtitles are not saved for guests.</p>
          )}
          {note && (
            <p aria-live="polite" className="text-xs text-warn">
              {note}
            </p>
          )}
          {blocked && (
            <p role="status" className="text-xs text-muted">
              The owner closed the chat.
            </p>
          )}
          {chatClosed && isOwner && <p className="text-xs text-muted">Chat is closed for others</p>}
          <div className={COMPOSER_ROW}>
            <ComposerPopup
              wide
              triggerLabel="Attach"
              triggerIcon={<PaperclipIcon />}
              disabled={blocked}
              tabs={[
                {
                  id: 'emoji',
                  label: 'Emoji',
                  icon: <SmileIcon />,
                  content: () => <EmojiGrid dense onPick={insert} />,
                },
                {
                  id: 'subtitles',
                  label: 'Subtitles',
                  icon: <CaptionsIcon />,
                  content: () => (
                    <SavedSubtitlesPicker
                      code={historyCode}
                      api={history}
                      send={(value) => chat.send(value)}
                    />
                  ),
                },
              ]}
            />
            <MessageInput
              {...box}
              onKeyDown={onKeyDown}
              aria-label="Message everyone"
              disabled={blocked}
              placeholder="Message"
              className={COMPOSER_INPUT}
            />
            <>
              <button
                type="button"
                onClick={send}
                disabled={blocked || text.trim() === ''}
                aria-label="Send message"
                title="Send message"
                className={`ctl-glass-on ${COMPOSER_BUTTON}`}
              >
                <SendIcon />
              </button>
            </>
          </div>
          {text.length >= COUNTER_FROM && (
            <p
              className={`text-right text-xs ${text.length >= CHAT_MAX_TEXT ? 'text-warn' : 'text-muted'}`}
            >
              {tooLong && <span role="status">The end of the pasted text did not fit. </span>}
              {text.length}/{CHAT_MAX_TEXT}
            </p>
          )}
        </div>
      }
    </div>
  );
}

export const ChatPanel = memo(ChatPanelImpl);
