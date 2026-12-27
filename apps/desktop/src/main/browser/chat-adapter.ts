/**
 * The one file that knows ChatGPT's page (ADR-0033, plan 3.3). The script runs in a private world of
 * the website, so the site's own scripts cannot see or call it. It answers with a short status word
 * only, never with page text; of the message box it reads just enough to know whether it is empty.
 * After sending it keeps the question at the top while the answer grows. For that it only looks at
 * where the question is, never at what the answer says.
 */
export const CHAT_WORLD_ID = 1001;

export interface ChatCall {
  /** One line of plain text. */
  text: string;
  /** The page must still be on this origin. */
  origin: string;
  /** Do nothing after this time: main has given up by then (a page load delays the script). */
  deadline: number;
  /** Counts up; `buildCancelScript` stops this call and every earlier one. */
  id: number;
}

// Plain JavaScript in a string: the build must not rewrite what runs in the page.
const HEAD = `(data) => {
  const COMPOSER = [
    '#prompt-textarea',
    'div[contenteditable="true"][data-virtualkeyboard]',
    'textarea[name="prompt-textarea"]',
    // The page for people who are not signed in (seen 2026-12-27).
    '#mobile-composer-prompt',
    'form[data-mobile-composer] textarea',
  ];
  const STOP = 'button[data-testid="stop-button"]';
  const STOP_IN_FORM = 'button[aria-label*="Stop"], button[data-stop-generating]';
  const SEND = 'button[data-testid="send-button"]';
  // Only a button that says Send: other buttons share this place (voice mode, for example).
  const SEND_IN_FORM =
    'button[aria-label*="Send"], button[data-composer-submit]:not([data-stop-generating])';
  const SEND_WAIT_MS = 1500;
  const POLL_MS = 30;
  const QUESTION = '[data-message-author-role="user"], [data-message-role="user"]';
  const FOLLOW_MS = 200;
  const FOLLOW_MAX_MS = 180000;
  const ANSWER_START_MS = 10000;
  const ANSWER_END_MS = 1000;

  if (location.origin !== data.origin) return 'wrong-page';
  if (Date.now() > data.deadline) return 'expired';
  const visible = (e) => e.checkVisibility?.({ visibilityProperty: true }) ?? true;
  /** If the page changes again: a text box with a Send button that is no search, dialog or old message. */
  const unknownBox = () =>
    [...document.querySelectorAll('form textarea, form [contenteditable="true"]')]
      .filter((e) => visible(e) && e.closest('form').querySelector(SEND + ',' + SEND_IN_FORM))
      .filter((e) => !e.closest('[role="dialog"], [role="search"], article, ' + QUESTION))
      .at(-1);
  const findBox = () => {
    const known = COMPOSER.flatMap((s) => [...document.querySelectorAll(s)]);
    return known.find(visible) ?? unknownBox() ?? known[0];
  };
  const box = findBox();
  // Cloudflare's page before ChatGPT: only the person can answer it.
  if (!box && (/^Just a moment/.test(document.title) || document.querySelector('[src*="/cdn-cgi/challenge-platform/"]')))
    return 'human-check';
  if (!box) return 'no-composer';
  const form = box.closest('form');
  const field = box instanceof HTMLTextAreaElement;
  const content = () => (field ? box.value : box.textContent);
  const usable = (b) => b && !b.disabled && b.getAttribute('aria-disabled') !== 'true';
  const sendButton = () =>
    [document.querySelector(SEND), form?.querySelector(SEND_IN_FORM)].find(usable);
  const answering = () =>
    document.querySelector(STOP) ||
    findBox()?.closest('form')?.querySelector(STOP_IN_FORM);
  const question = () => [...document.querySelectorAll(QUESTION)].at(-1);
  /** The question goes to the top of the scrolling area; true when it is there. */
  const toTop = (message) => {
    let area = message.parentElement;
    while (area && !(/auto|scroll/.test(getComputedStyle(area).overflowY) && area.scrollHeight > area.clientHeight)) {
      area = area.parentElement;
    }
    area ??= document.scrollingElement;
    if (!area) return false;
    const areaTop = area === document.scrollingElement ? 0 : area.getBoundingClientRect().top;
    const height = area.clientHeight;
    // The site's own bar lies over the top of the area.
    const bar = document.querySelector('header')?.getBoundingClientRect().bottom ?? 0;
    const top = areaTop + Math.min(Math.max(bar - areaTop, 0), 100) + 8;
    const rect = message.getBoundingClientRect();
    // A long question shows its end only, so there is room for the answer.
    const wanted = Math.min(top, areaTop + height * 0.4 - rect.height);
    const move = rect.top - wanted;
    if (Math.abs(move) > 2) area.scrollTo({ top: area.scrollTop + move, behavior: 'instant' });
    return Math.abs(message.getBoundingClientRect().top - wanted) <= 2;
  };
  /** Until the answer is complete or the person takes over. */
  const follow = (earlier) =>
    new Promise((resolve) => {
      const start = Date.now();
      let lastBusy = 0;
      let result = 'no-question';
      const INPUT = ['wheel', 'touchstart', 'pointerdown', 'keydown'];
      // Ctrl, Alt, Shift or Windows alone moves nothing: it is mostly the start of an app shortcut.
      const ALONE = ['Control', 'Alt', 'AltGraph', 'Shift', 'Meta'];
      const byPerson = (event) =>
        event.isTrusted && !ALONE.includes(event.key) && end('by-person');
      let ended = false;
      const end = (kind) => {
        ended = true;
        for (const name of INPUT) removeEventListener(name, byPerson, true);
        resolve(kind);
      };
      for (const name of INPUT) addEventListener(name, byPerson, { capture: true, passive: true });
      const step = () => {
        if (ended) return;
        if (globalThis.hbFollowing !== data.id || globalThis.hbCancelled >= data.id) return end('stopped');
        const now = Date.now();
        const message = question();
        if (message && message !== earlier) result = toTop(message) ? 'on-top' : 'short-answer';
        if (answering()) lastBusy = now;
        const over = lastBusy ? now - lastBusy > ANSWER_END_MS : now - start > ANSWER_START_MS;
        if (over || now - start > FOLLOW_MAX_MS) return end(result);
        setTimeout(step, FOLLOW_MS);
      };
      step();
    });
`;

const TEXT_BODY = `
  if (answering()) return 'busy';
  // A send button that already works with no text means something else waits, like a file.
  if (content().trim() !== '' || sendButton()) return 'draft';

  const before = document.activeElement;
  const selection = getSelection();
  const ranges = [];
  for (let i = 0; i < selection.rangeCount; i += 1) ranges.push(selection.getRangeAt(i).cloneRange());
  const restore = () => {
    if (!before || before === box || box.contains(before) || !before.isConnected) return;
    if (!before.matches('input, textarea, select, [contenteditable]:not([contenteditable="false"])')) return;
    before.focus();
    // Inputs keep their own selection.
    if (before.matches('input, textarea, select')) return;
    selection.removeAllRanges();
    for (const range of ranges) selection.addRange(range);
  };

  box.focus();
  if (field) box.setSelectionRange(box.value.length, box.value.length);
  else {
    const last = box.lastElementChild;
    const range = document.createRange();
    range.selectNodeContents(last && last.tagName === 'P' ? last : box);
    range.collapse(false);
    selection.removeAllRanges();
    selection.addRange(range);
  }
  const old = content();
  const added = (old !== '' && !/\\s$/.test(old) ? ' ' : '') + data.text;
  if (!document.execCommand('insertText', false, added) && field) {
    const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
    set.call(box, old + added);
    box.dispatchEvent(new Event('input', { bubbles: true }));
  }
  if (content() === old) {
    restore();
    return 'insert-failed';
  }
  // Timers, not animation frames: those may not run while the window is hidden.
  return new Promise((resolve) => {
    const until = Math.min(Date.now() + SEND_WAIT_MS, data.deadline);
    const inserted = content();
    const check = () => {
      // Never send after main gave up or pasting was turned off, nor words typed meanwhile.
      if (Date.now() > data.deadline || globalThis.hbCancelled >= data.id || content() !== inserted) {
        restore();
        return resolve('no-send-button');
      }
      const button = sendButton();
      if (!button && Date.now() < until) return setTimeout(check, POLL_MS);
      if (button) {
        const earlier = question();
        button.click();
        globalThis.hbFollowing = data.id;
        globalThis.hbFollowed = follow(earlier);
      }
      restore();
      resolve(button ? 'ok' : 'no-send-button');
    };
    check();
  });
}`;

/** Attaches a picture like Ctrl+V does, waits until it is uploaded, and sends it with any draft. */
const PICTURE_BODY = `
  const PICTURE_WAIT_MS = 60000;
  const TAKEN_WAIT_MS = 1500;
  const PICTURE_POLL_MS = 250;
  // Attached files show as a picture, or with a button to remove them.
  const attached = () =>
    (form ?? box.parentElement).querySelectorAll('img, [style*="url("], button[aria-label*="Remove"]').length;
  const old = content();
  const before = attached();
  const bytes = Uint8Array.from(atob(data.picture), (c) => c.charCodeAt(0));
  const files = new DataTransfer();
  files.items.add(new File([bytes], 'screenshot.jpg', { type: 'image/jpeg' }));
  const paste = new ClipboardEvent('paste', { clipboardData: files, bubbles: true, cancelable: true });
  box.dispatchEvent(paste);
  let taken = paste.defaultPrevented;
  const start = Date.now();
  return new Promise((resolve) => {
    let ready = 0;
    const check = () => {
      if (globalThis.hbCancelled >= data.id) return resolve('added');
      const waited = Date.now() - start;
      const there = attached() > before;
      if (!there && !taken && waited > TAKEN_WAIT_MS) {
        taken = true;
        const input = (form ?? document).querySelector('input[type="file"]') ?? document.querySelector('input[type="file"]');
        if (!input) return resolve('not-attached');
        input.files = files.files;
        input.dispatchEvent(new Event('change', { bubbles: true }));
      }
      // Never send words the person is still typing.
      if (there && content() !== old) return resolve('added');
      const button = there && !answering() ? sendButton() : null;
      ready = button ? ready + 1 : 0;
      if (ready > 1) {
        const earlier = question();
        button.click();
        globalThis.hbFollowing = data.id;
        globalThis.hbFollowed = follow(earlier);
        return resolve('ok');
      }
      if (waited > PICTURE_WAIT_MS) return resolve(there ? 'added' : 'not-attached');
      setTimeout(check, PICTURE_POLL_MS);
    };
    check();
  });
}`;

const FOLLOW_RESULTS = ['on-top', 'short-answer', 'no-question', 'by-person', 'stopped'] as const;
export const isFollowResult = (value: unknown): value is (typeof FOLLOW_RESULTS)[number] =>
  (FOLLOW_RESULTS as readonly unknown[]).includes(value);
/** Answers when the last sent question needs no more scrolling. */
export const FOLLOW_RESULT_SCRIPT = 'globalThis.hbFollowed';

/** Runs in the same private world, so only this app can set the mark. */
export function buildCancelScript(id: number): string {
  return `globalThis.hbCancelled = ${JSON.stringify(id)}`;
}

/** The text goes in as JSON data only, never as part of the script's own source. */
export function buildChatScript(call: ChatCall): string {
  return `(${HEAD}${TEXT_BODY})(${JSON.stringify(call)})`;
}

/** Longer than the page itself waits for the upload and for ChatGPT to finish an answer. */
export const PICTURE_TIMEOUT_MS = 65_000;

/** `picture` is a JPEG in base64; it goes in as data only, like the text. */
export function buildPictureScript(call: Omit<ChatCall, 'text'> & { picture: string }): string {
  return `(${HEAD}${PICTURE_BODY})(${JSON.stringify(call)})`;
}
