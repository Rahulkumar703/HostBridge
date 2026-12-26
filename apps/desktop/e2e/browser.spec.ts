import { execFile } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { createRequire } from 'node:module';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import {
  _electron as electron,
  expect,
  test,
  type ElectronApplication,
  type Page,
} from '@playwright/test';

// Browser mode (ADR-0033) against a tiny local server, never a real website. The first page is
// replaced with HOSTBRIDGE_BROWSER_HOME, which the app reads only when it is NOT packaged.
const electronPath = createRequire(__filename)('electron') as string;
const appDir = join(__dirname, '..');

test.skip(!!process.env['HOSTBRIDGE_EXE'], 'a packaged app ignores the test home page');

let server: Server;
let elsewhere: Server;
let home: string;
let otherHome: string;
let userData: string;
let app: ElectronApplication;
let page: Page;

const BOUNDS = { x: 20, y: 60, width: 400, height: 300 };

async function launch(override = true): Promise<void> {
  app = await electron.launch({
    executablePath: electronPath,
    args: [appDir, `--user-data-dir=${userData}`],
    env: {
      ...(process.env as Record<string, string>),
      HOSTBRIDGE_BROWSER_HOME: override ? home : '',
    },
  });
  page = await app.firstWindow();
  await expect(page.getByRole('heading', { name: 'HostBridge' })).toBeVisible();
}

/** What the website view looks like from main, or null if there is none. */
const view = () =>
  app.evaluate(({ BrowserWindow, WebContentsView }, origin) => {
    const win = BrowserWindow.getAllWindows().find((w) => !w.getParentWindow());
    for (const child of win?.contentView.children ?? []) {
      if (!(child instanceof WebContentsView)) continue;
      const contents = child.webContents;
      if (!contents.getURL().startsWith(origin)) continue;
      return { url: contents.getURL(), bounds: child.getBounds(), visible: child.getVisible() };
    }
    return null;
  }, home);

/** Runs a script inside the website. */
const inSite = (script: string): Promise<unknown> =>
  app.evaluate(
    ({ webContents }, [origin, code]) =>
      webContents
        .getAllWebContents()
        .find((c) => c.getURL().startsWith(origin as string))
        ?.executeJavaScript(code as string, true),
    [home, script],
  );

async function openBrowser(): Promise<void> {
  await page.evaluate(() => window.hostbridge.browser.open());
  await page.evaluate((b) => window.hostbridge.browser.setBounds(b), BOUNDS);
  await expect
    .poll(() => page.evaluate(async () => (await window.hostbridge.browser.getState()).loading))
    .toBe(false);
  await expect.poll(async () => (await view())?.url).toContain(home);
}

/** A stand-in for ChatGPT: the same hooks in the page, and a list of what was sent. */
const FAKE_CHAT = `<!doctype html><title>Fake chat</title>
<input id="other"><ul id="sent"></ul>
<form><div id="prompt-textarea" contenteditable="true"></div>
<button type="button" data-testid="send-button" disabled>Send</button></form>
<script>
  const box = document.getElementById('prompt-textarea');
  const send = document.querySelector('[data-testid="send-button"]');
  // Enabled a moment later, like a re-render.
  box.addEventListener('input', () =>
    setTimeout(() => (send.disabled = !box.textContent.trim()), 20));
  send.addEventListener('click', () => {
    const item = document.createElement('li');
    item.textContent = box.textContent;
    document.getElementById('sent').append(item);
    box.textContent = '';
    send.disabled = true;
  });
</script>`;

/** Like ChatGPT with an older chat: it scrolls in a box, the answer grows, a bar lies on top. */
const LONG_CHAT = `<!doctype html><title>Long chat</title><body style="margin:0;height:100vh;overflow:hidden">
<div id="area" style="height:100vh;overflow-y:auto;scroll-behavior:smooth">
<header style="position:sticky;top:0;height:40px;background:#eee">bar</header>
<div id="turns"><div data-message-author-role="user">old question</div>
<div style="height:1500px">old answer</div></div>
<form style="position:sticky;bottom:0"><div id="prompt-textarea" contenteditable="true"></div>
<button type="button" data-testid="send-button">Send</button></form></div>
<script>
  const box = document.getElementById('prompt-textarea');
  const send = document.querySelector('[data-testid="send-button"]');
  const area = document.getElementById('area');
  send.disabled = true;
  area.scrollTop = 0;
  box.addEventListener('input', () => (send.disabled = !box.textContent.trim()));
  send.addEventListener('click', () => {
    const turns = document.getElementById('turns');
    const question = document.createElement('div');
    question.dataset.messageAuthorRole = 'user';
    question.id = 'question';
    question.textContent = box.textContent;
    const answer = document.createElement('div');
    answer.id = 'answer';
    turns.append(question, answer);
    box.textContent = '';
    send.disabled = true;
    const stop = document.createElement('button');
    stop.type = 'button';
    stop.dataset.testid = 'stop-button';
    document.querySelector('form').append(stop);
    let lines = 0;
    const timer = setInterval(() => {
      answer.append(document.createElement('br'), 'line ' + ++lines);
      if (lines < 80) return;
      clearInterval(timer);
      stop.remove();
    }, 40);
  });
</script>`;

/** Takes a pasted picture, or one from its file input, "uploads" it, and lists what was sent. */
const pictureChat = (
  takesPaste: boolean,
) => `<!doctype html><title>Picture chat</title><ul id="sent"></ul>
<form><div id="shown"></div><input type="file" hidden><div id="prompt-textarea" contenteditable="true"></div>
<button type="button" data-testid="send-button" disabled>Send</button></form>
<script>
  const box = document.getElementById('prompt-textarea');
  const send = document.querySelector('[data-testid="send-button"]');
  const file = document.querySelector('input');
  let picture = null;
  const attach = async (taken) => {
    const size = await createImageBitmap(taken);
    picture = [taken.type, taken.name, size.width, size.height].join(' ');
    shown.append(document.createElement('img'));
    setTimeout(() => (send.disabled = false), 700);
  };
  box.addEventListener('paste', (event) => {
    if (!${String(takesPaste)} || event.clipboardData.files.length !== 1) return;
    event.preventDefault();
    attach(event.clipboardData.files[0]);
  });
  file.addEventListener('change', () => attach(file.files[0]));
  box.addEventListener('input', () => (send.disabled = false));
  send.addEventListener('click', () => {
    const item = document.createElement('li');
    item.textContent = picture + ' | ' + box.textContent;
    sent.append(item);
    box.textContent = shown.textContent = '';
    picture = null;
    send.disabled = true;
  });
</script>`;

/** Like ChatGPT's top strip: the page says dragging it moves the window. */
const DRAG_HEADER = `<!doctype html><title>Header</title><body style="margin:0">
<header style="-webkit-app-region:drag;height:60px"><button id="side"
 style="position:absolute;left:0;top:0;width:60px;height:60px">Menu</button></header>
<div id="video" style="background:navy">video</div>`;

function localServer(): Server {
  return createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'text/html', 'cache-control': 'no-store' });
    res.end(
      req.url === '/chat'
        ? FAKE_CHAT
        : req.url === '/long'
          ? LONG_CHAT
          : req.url?.startsWith('/picture')
            ? pictureChat(req.url === '/picture')
            : req.url === '/header'
              ? DRAG_HEADER
              : '<!doctype html><title>Local site</title><input autofocus>',
    );
  });
}

async function listen(target: Server): Promise<string> {
  await new Promise<void>((resolve) => target.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${(target.address() as AddressInfo).port}/`;
}

test.beforeAll(async () => {
  server = localServer();
  elsewhere = localServer(); // another port is another origin
  home = await listen(server);
  otherHome = await listen(elsewhere);
});

test.afterAll(() => {
  server.close();
  elsewhere.close();
});

test.beforeEach(async () => {
  userData = mkdtempSync(join(tmpdir(), 'hb-e2e-browser-'));
  await launch();
});

test.afterEach(async () => {
  await app.close().catch(() => undefined);
  rmSync(userData, { recursive: true, force: true });
});

test('shows the website at the given bounds, locked down, and removes it again', async () => {
  await openBrowser();
  expect(await view()).toMatchObject({ visible: true, bounds: BOUNDS });
  expect(await inSite(`[typeof window.hostbridge, typeof require, typeof process].join()`)).toBe(
    'undefined,undefined,undefined',
  );

  // file: and app: are refused from the address bar and from the page itself.
  for (const address of ['file:///C:/Windows/win.ini', 'app://hostbridge/']) {
    expect(await page.evaluate((a) => window.hostbridge.browser.navigate(a), address)).toBe(false);
    await inSite(`location.href = ${JSON.stringify(address)}; 1`);
    expect(await inSite(`window.open(${JSON.stringify(address)}) === null`)).toBe(true);
  }
  await page.waitForTimeout(500);
  expect((await view())?.url).toBe(home);

  await page.evaluate(() => window.hostbridge.browser.setBounds(null));
  expect((await view())?.visible).toBe(false);

  await page.evaluate(() => window.hostbridge.browser.close());
  expect(await view()).toBeNull();

  await openBrowser();
  await page.reload();
  await expect.poll(view).toBeNull();
});

test('a pop-up gets no bridge and closes with browser mode', async () => {
  await openBrowser();
  const popups = () =>
    app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()
        .filter((w) => w.getParentWindow())
        .map((w) => ({ visible: w.isVisible(), url: w.webContents.getURL() })),
    );
  await inSite(`window.open(${JSON.stringify(`${home}popup`)}); 1`);
  await expect.poll(popups).toEqual([{ visible: true, url: `${home}popup` }]);
  expect(
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()
        .find((w) => w.getParentWindow())
        ?.webContents.executeJavaScript('typeof window.hostbridge'),
    ),
  ).toBe('undefined');
  await page.evaluate(() => window.hostbridge.browser.close());
  await expect.poll(popups).toEqual([]);
});

test('a login cookie survives a restart until the data is cleared', async () => {
  await openBrowser();
  await inSite(`document.cookie = 'login=yes; max-age=3600'; 1`);
  await app.close();
  await launch();
  await openBrowser();
  expect(await inSite('document.cookie')).toBe('login=yes');

  await page.evaluate(() => window.hostbridge.browser.clearData());
  await openBrowser();
  expect(await inSite('document.cookie')).toBe('');
});

test('an in-app key pressed in the website arrives as an action name', async () => {
  await openBrowser();
  await page.evaluate(() => {
    const w = window as unknown as { actions: string[] };
    w.actions = [];
    window.hostbridge.browser.onShortcut((action) => w.actions.push(action));
  });
  // Key events made by the website's own scripts never reach main.
  await inSite(`window.dispatchEvent(new KeyboardEvent('keydown',
    { key: 'd', code: 'KeyD', ctrlKey: true, bubbles: true }));
    document.activeElement.dispatchEvent(new KeyboardEvent('keydown',
    { key: 'd', code: 'KeyD', ctrlKey: true, bubbles: true })); 1`);
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => (window as unknown as { actions: string[] }).actions)).toEqual(
    [],
  );
  await app.evaluate(({ webContents }, origin) => {
    const site = webContents.getAllWebContents().find((c) => c.getURL().startsWith(origin));
    site?.focus();
    site?.sendInputEvent({ type: 'keyDown', keyCode: 'D', modifiers: ['control'] });
  }, home);
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { actions: string[] }).actions))
    .toEqual(['toggleMicrophone']);
});

/** Clicks in the website with real input events, as a person would. */
const click = (
  x: number,
  y: number,
  button: 'left' | 'middle' = 'left',
  modifiers: string[] = [],
) =>
  app.evaluate(
    ({ webContents }, input) => {
      const site = webContents.getAllWebContents().find((c) => c.getURL() === input.origin);
      site?.focus();
      for (const type of ['mouseDown', 'mouseUp'] as const) {
        site?.sendInputEvent({
          type,
          x: input.x,
          y: input.y,
          button: input.button,
          clickCount: 1,
          modifiers: input.modifiers as ('control' | 'shift')[],
        });
      }
    },
    { origin: home, x, y, button, modifiers },
  );

/** Every pop-up window, with what session it runs in. */
const childWindows = () =>
  app.evaluate(({ BrowserWindow, session }) => {
    const browser = session.fromPartition('persist:hb-browser');
    return BrowserWindow.getAllWindows()
      .filter((w) => w.getParentWindow() !== null || w.webContents.session === browser)
      .map((w) => ({
        browserSession: w.webContents.session === browser,
        url: w.webContents.getURL(),
        title: w.getTitle(),
      }));
  });

const closeChildWindows = async (): Promise<void> => {
  await app.evaluate(({ BrowserWindow }) => {
    for (const w of BrowserWindow.getAllWindows()) if (w.getParentWindow()) w.destroy();
  });
  await expect.poll(childWindows).toEqual([]);
};

test('every way of opening a window stays in the browser session, titled by its host', async () => {
  await openBrowser();
  const target = `${home}next`;
  const host = new URL(home).host;
  await inSite(`
    document.body.innerHTML = '';
    for (const [top, rel] of [[0, ''], [50, 'noopener']]) {
      const a = document.createElement('a');
      a.href = ${JSON.stringify(target)};
      a.textContent = 'link';
      if (rel) { a.target = '_blank'; a.rel = rel; }
      a.style.cssText = 'position:fixed;left:0;width:200px;height:40px;top:' + top + 'px';
      document.body.append(a);
    }
    // Drawn before the first click, or the click finds nothing.
    new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(1))))`);

  const ways: [string, () => Promise<unknown>][] = [
    ['ctrl-click', () => click(20, 20, 'left', ['control'])],
    ['shift-click', () => click(20, 20, 'left', ['shift'])],
    ['middle-click', () => click(20, 20, 'middle')],
    ['target=_blank noopener', () => click(20, 70)],
    [
      'window.open with webviewTag',
      () => inSite(`window.open(${JSON.stringify(target)}, '_blank', 'webviewTag=yes'); 1`),
    ],
  ];
  for (const [name, openIt] of ways) {
    await openIt();
    await expect
      .poll(childWindows, { message: name })
      .toEqual([{ browserSession: true, url: target, title: `Not secure - ${host}` }]);
    expect(
      await app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()
          .find((w) => w.getParentWindow())
          ?.webContents.executeJavaScript(
            `[typeof window.hostbridge, document.createElement('webview').constructor.name].join()`,
          ),
      ),
      name,
    ).toMatch(/^undefined,HTML(Unknown)?Element$/);
    await closeChildWindows();
  }
  // None of them took the website away from the view.
  expect((await view())?.url).toBe(home);
});

test('an empty pop-up keeps its opener and runs in the browser session', async () => {
  await openBrowser();
  expect(await inSite(`window.open('about:blank') !== null`)).toBe(true);
  await expect.poll(async () => (await childWindows()).length).toBe(1);
  expect((await childWindows())[0]).toMatchObject({ browserSession: true, title: 'Empty page' });
  expect(
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()
        .find((w) => w.getParentWindow())
        ?.webContents.executeJavaScript('window.opener !== null'),
    ),
  ).toBe(true);
});

test('the website can copy only right after a real click, and never read the clipboard', async () => {
  await openBrowser();
  const before = await app.evaluate(({ clipboard }) => clipboard.readText());
  const write = () =>
    inSite(`navigator.clipboard.writeText('from-site').then(() => 'ok', () => 'refused')`);
  await app.evaluate(({ webContents }, origin) => {
    webContents
      .getAllWebContents()
      .find((c) => c.getURL() === origin)
      ?.focus();
  }, home);
  expect(await write()).toBe('refused');

  await click(300, 200);
  expect(await write()).toBe('ok');
  expect(await app.evaluate(({ clipboard }) => clipboard.readText())).toBe('from-site');
  expect(await inSite(`navigator.clipboard.readText().then(() => 'ok', () => 'refused')`)).toBe(
    'refused',
  );
  await app.evaluate(({ clipboard }, text) => clipboard.writeText(text), before);
});

/**
 * Subtitles on, without any audio or network: a made-up cloud key, so no model is downloaded and
 * nothing connects until sound arrives. Lines are then given to main as if the engine wrote them, by
 * finding its process object from the test (the app has no test channel).
 */
async function startSubtitles(): Promise<(text: string) => Promise<void>> {
  await app.evaluate(() => {
    const { EventEmitter } = process.getBuiltinModule('node:events');
    const proto = EventEmitter.prototype;
    const on = proto.on;
    proto.on = function (name, listener) {
      if (name === 'message' && 'postMessage' in this && 'kill' in this) {
        (globalThis as { hbWorker?: unknown }).hbWorker = this;
      }
      return on.call(this, name, listener);
    };
  });
  await page.evaluate(async () => {
    const { subtitles } = window.hostbridge;
    await subtitles.addKey('test', 'a'.repeat(32));
    await subtitles.setEngine('cloud', true);
    await subtitles.start();
  });
  await expect
    .poll(() => page.evaluate(async () => (await window.hostbridge.subtitles.getStatus()).state))
    .toBe('on');
  let seq = 0;
  return (text) =>
    app.evaluate(
      (_electron, line) => {
        const { hbWorker } = globalThis as unknown as {
          hbWorker: { emit(name: string, message: unknown): void };
        };
        hbWorker.emit('message', { type: 'line', sourceId: 'share:computer', ...line });
      },
      { seq: (seq += 1), text },
    );
}

async function startPasting(): Promise<(text: string) => Promise<void>> {
  const say = await startSubtitles();
  await openBrowser();
  await page.evaluate(() =>
    window.hostbridge.browser.setPrefs({ pasteNoticeAccepted: true, pasteMode: 'send' }),
  );
  await page.evaluate((url) => window.hostbridge.browser.navigate(url), `${home}chat`);
  await expect.poll(() => inSite(`document.title`)).toBe('Fake chat');
  return say;
}

const chat = () =>
  inSite(`({ box: document.getElementById('prompt-textarea').textContent,
    sent: [...document.querySelectorAll('#sent li')].map((li) => li.textContent) })`);

test('send mode sends exactly once, also with the window hidden', async () => {
  const say = await startPasting();
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()
      .find((w) => !w.getParentWindow())
      ?.hide();
  });
  await say('one');
  await say('two');
  await expect.poll(chat, { timeout: 10_000 }).toEqual({ box: '', sent: ['one two'] });
  await page.waitForTimeout(2500);
  expect(await chat()).toEqual({ box: '', sent: ['one two'] });
});

test('send mode never sends a draft, and waits while the site is answering', async () => {
  const say = await startPasting();
  const status = () =>
    page.evaluate(async () => (await window.hostbridge.browser.getState()).pasteStatus);
  await inSite(`document.getElementById('prompt-textarea').textContent = 'my draft'; 1`);
  await say('heard');
  await expect.poll(status, { timeout: 10_000 }).toBe('draft');
  expect(await chat()).toEqual({ box: 'my draft', sent: [] });

  await inSite(`const stop = document.createElement('button');
    stop.type = 'button'; stop.dataset.testid = 'stop-button';
    document.querySelector('form').append(stop);
    document.getElementById('prompt-textarea').textContent = ''; 1`);
  await expect.poll(status).toBe('busy');
  expect(await chat()).toEqual({ box: '', sent: [] });

  await inSite(`document.querySelector('[data-testid="stop-button"]').remove(); 1`);
  await expect.poll(chat).toEqual({ box: '', sent: ['heard'] });
});

test('the question goes to the top while the answer grows, until the person scrolls', async () => {
  const say = await startPasting();
  await page.evaluate((url) => window.hostbridge.browser.navigate(url), `${home}long`);
  await expect.poll(() => inSite(`document.title`)).toBe('Long chat');
  const top = () => inSite(`Math.round(question.getBoundingClientRect().top)`) as Promise<number>;
  const lines = () => inSite(`document.querySelectorAll('#answer br').length`) as Promise<number>;
  const ask = async (text: string) => {
    await say(text);
    await expect.poll(() => inSite(`document.getElementById('question')?.textContent`)).toBe(text);
  };
  // The real mouse stays out: a wheel turn over this window counts as the person scrolling. Events
  // sent by the test still arrive.
  await app.evaluate(({ BrowserWindow }) => {
    for (const w of BrowserWindow.getAllWindows()) w.setIgnoreMouseEvents(true);
  });
  await ask('What is Java?');
  // Just below the site's own bar, and still there when the answer is complete.
  await expect.poll(top).toBe(48);
  expect(await lines()).toBeLessThan(80);
  await expect.poll(lines).toBe(80);
  await page.waitForTimeout(400);
  expect(await top()).toBe(48);

  // Once more: the person scrolls, and the app leaves the page alone.
  await inSite(
    `document.getElementById('question').id = ''; document.getElementById('answer').id = ''; 1`,
  );
  await page.waitForTimeout(1000);
  await ask('And Kotlin?');
  // A key like Ctrl alone starts a shortcut and does not count as taking over.
  await app.evaluate(({ webContents }, origin) => {
    const site = webContents.getAllWebContents().find((c) => c.getURL().startsWith(origin));
    site?.sendInputEvent({ type: 'keyDown', keyCode: 'Control' });
    site?.sendInputEvent({ type: 'keyUp', keyCode: 'Control' });
  }, home);
  await expect.poll(top).toBe(48);
  await app.evaluate(({ webContents }, origin) => {
    webContents
      .getAllWebContents()
      .find((c) => c.getURL().startsWith(origin))
      ?.sendInputEvent({ type: 'mouseWheel', x: 100, y: 100, deltaX: 0, deltaY: 200 });
  }, home);
  await expect.poll(top).toBeGreaterThan(100);
  await page.waitForTimeout(700);
  expect(await top()).toBeGreaterThan(100);
});

/** Presses Ctrl+Alt and a letter as a keyboard would, so Windows delivers the global key. */
async function pressCtrlAlt(letter: string): Promise<void> {
  const script = join(userData, 'press.ps1');
  writeFileSync(
    script,
    `param([int]$k)
Add-Type -TypeDefinition 'using System;using System.Runtime.InteropServices;public class K{[DllImport("user32.dll")]public static extern void keybd_event(byte v,byte s,uint f,UIntPtr e);}'
foreach($v in 0x11,0x12,$k){[K]::keybd_event($v,0,0,[UIntPtr]::Zero)}
foreach($v in $k,0x12,0x11){[K]::keybd_event($v,0,2,[UIntPtr]::Zero)}`,
  );
  await promisify(execFile)(
    'powershell',
    ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, `${letter.charCodeAt(0)}`],
    { timeout: 15_000 },
  );
}

test('the scroll keys move the part of the website that scrolls', async () => {
  await openBrowser();
  await page.evaluate((url) => window.hostbridge.browser.navigate(url), `${home}long`);
  await expect.poll(() => inSite(`document.title`)).toBe('Long chat');
  // Never press a key that this app does not own: another program would get it.
  const owned = await app.evaluate(({ globalShortcut }) =>
    ['Control+Alt+U', 'Control+Alt+D'].map((key) => globalShortcut.isRegistered(key)),
  );
  expect(owned).toEqual([true, true]);
  const top = () => inSite(`Math.round(area.scrollTop)`) as Promise<number>;
  const step = BOUNDS.height * 0.4;
  await expect.poll(top).toBe(0);
  await pressCtrlAlt('D');
  await expect.poll(top).toBe(step);
  await pressCtrlAlt('D');
  await expect.poll(top).toBe(step * 2);
  await pressCtrlAlt('U');
  await expect.poll(top).toBe(step);
});

test('the screenshot key sends one picture of the screen, with words already typed', async () => {
  await openBrowser();
  const owned = await app.evaluate(({ globalShortcut }) =>
    globalShortcut.isRegistered('Control+Alt+Enter'),
  );
  expect(owned).toBe(true);
  const status = () =>
    page.evaluate(async () => (await window.hostbridge.browser.getState()).screenshot);
  const sent = () =>
    inSite(`[...document.querySelectorAll('#sent li')].map((li) => li.textContent)`);
  // A page that takes Ctrl+V, and one that only takes files from its own button.
  for (const path of ['picture', 'picture-file']) {
    await page.evaluate((url) => window.hostbridge.browser.navigate(url), `${home}${path}`);
    await expect
      .poll(() => inSite(`location.pathname + document.title`))
      .toBe(`/${path}Picture chat`);
    await inSite(`document.getElementById('prompt-textarea').textContent = 'What is this?'; 1`);
    await pressCtrlAlt('\r');
    await expect.poll(status, { timeout: 10_000 }).toBe('sent');
    expect(await sent()).toEqual([
      expect.stringMatching(/^image\/jpeg screenshot\.jpg \d{3,4} \d{3,4} \| What is this\?$/),
    ]);
  }
  await expect.poll(status, { timeout: 8000 }).toBeNull();
});

test('a line heard while the page reloads is sent once, after it has loaded', async () => {
  const say = await startPasting();
  await say('during reload');
  await page.evaluate(() => window.hostbridge.browser.command('reload'));
  await expect.poll(chat, { timeout: 10_000 }).toEqual({ box: '', sent: ['during reload'] });
});

test('nothing is pasted on another origin, then or later', async () => {
  const say = await startPasting();
  await page.evaluate((url) => window.hostbridge.browser.navigate(url), `${otherHome}chat`);
  await expect
    .poll(() => page.evaluate(async () => (await window.hostbridge.browser.getState()).pasteStatus))
    .toBe('elsewhere');
  await expect.poll(async () => (await view())?.url ?? null).toBeNull();
  await say('not here');
  await page.evaluate((url) => window.hostbridge.browser.navigate(url), `${home}chat`);
  await expect.poll(() => inSite(`document.title`)).toBe('Fake chat');
  await page.waitForTimeout(2500);
  expect(await chat()).toEqual({ box: '', sent: [] });
});

const state = () => page.evaluate(() => window.hostbridge.browser.getState());

/** What Windows thinks is at this place of the website: 1 is a normal area, 2 a title bar. */
async function windowsHitTest(x: number, y: number): Promise<number> {
  const at = await app.evaluate(
    ({ BrowserWindow, screen }, point) => {
      const win = BrowserWindow.getAllWindows().find((w) => !w.getParentWindow())!;
      const content = win.getContentBounds();
      return {
        handle: win.getNativeWindowHandle().readBigInt64LE().toString(),
        ...screen.dipToScreenPoint({ x: content.x + point.x, y: content.y + point.y }),
      };
    },
    { x: BOUNDS.x + x, y: BOUNDS.y + y },
  );
  const script = join(userData, 'hit.ps1');
  writeFileSync(
    script,
    `param([long]$h,[int]$x,[int]$y)
Add-Type -TypeDefinition 'using System;using System.Runtime.InteropServices;public class W{[DllImport("user32.dll")]public static extern IntPtr SendMessage(IntPtr h,uint m,IntPtr w,IntPtr l);[DllImport("user32.dll")]public static extern bool SetProcessDPIAware();}'
[void][W]::SetProcessDPIAware()
[W]::SendMessage([IntPtr]$h,0x84,[IntPtr]0,[IntPtr](($y -shl 16) -bor ($x -band 0xffff))).ToInt64()`,
  );
  const { stdout } = await promisify(execFile)(
    'powershell',
    ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, at.handle, `${at.x}`, `${at.y}`],
    { timeout: 15_000 },
  );
  return Number(stdout.trim());
}

test('a button in a "drag the window" strip of a website can be clicked', async () => {
  await openBrowser();
  await page.evaluate((url) => window.hostbridge.browser.navigate(url), `${home}header`);
  await expect.poll(() => inSite('document.title')).toBe('Header');
  await expect.poll(() => windowsHitTest(30, 30)).toBe(1);
  await expect.poll(() => windowsHitTest(200, 30)).toBe(1);
});

test('pinching zooms the website, also after going to another page', async () => {
  await openBrowser();
  for (const path of ['', 'header']) {
    await page.evaluate((url) => window.hostbridge.browser.navigate(url), `${home}${path}`);
    await expect.poll(async () => (await view())?.url).toBe(`${home}${path}`);
    await expect.poll(async () => (await state()).loading).toBe(false);
    await app.evaluate(async ({ webContents }, origin) => {
      const site = webContents.getAllWebContents().find((c) => c.getURL().startsWith(origin))!;
      site.debugger.attach();
      await site.debugger.sendCommand('Input.synthesizePinchGesture', {
        x: 200,
        y: 150,
        scaleFactor: 2,
      });
      site.debugger.detach();
    }, home);
    await expect.poll(() => inSite('visualViewport.scale')).toBeGreaterThan(1.5);
  }
});

test('a website video can go full screen and everything comes back', async () => {
  await openBrowser();
  await page.evaluate((url) => window.hostbridge.browser.navigate(url), `${home}header`);
  await expect.poll(async () => (await view())?.url).toBe(`${home}header`);
  await expect.poll(async () => (await state()).loading).toBe(false);
  const fullScreen = () =>
    app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()
        .find((w) => !w.getParentWindow())!
        .isFullScreen(),
    );
  // A refused request is never answered, so the page stops waiting after a second.
  const request = () =>
    inSite(`Promise.race([
      document.getElementById('video').requestFullscreen().then(() => 'ok', () => 'refused'),
      new Promise((done) => setTimeout(done, 1000, 'refused')),
    ])`);
  const press = () =>
    app.evaluate(({ webContents }, origin) => {
      const site = webContents.getAllWebContents().find((c) => c.getURL().startsWith(origin))!;
      site.focus();
      for (const type of ['mouseDown', 'mouseUp'] as const) {
        site.sendInputEvent({ type, x: 300, y: 250, button: 'left', clickCount: 1 });
      }
    }, home);
  expect(await request()).toBe('refused'); // nobody clicked
  expect(await fullScreen()).toBe(false);
  await page.evaluate(() => window.hostbridge.browser.command('reload')); // drops the open request
  await page.waitForTimeout(500);
  await expect.poll(async () => (await state()).loading).toBe(false);
  await press();
  expect(await request()).toBe('ok');
  await expect.poll(async () => (await state()).fullScreen).toBe(true);
  await expect.poll(fullScreen).toBe(true);
  await page.evaluate(() => window.hostbridge.browser.command('exitFullScreen'));
  await expect.poll(async () => (await state()).fullScreen).toBe(false);
  await expect.poll(fullScreen).toBe(false);

  await press();
  expect(await request()).toBe('ok');
  await expect.poll(fullScreen).toBe(true);
  await page.evaluate(() => window.hostbridge.browser.close());
  await expect.poll(fullScreen).toBe(false);
});

test('main says when the mouse reaches the top edge of the website', async () => {
  await openBrowser();
  const move = (x: number, y: number) =>
    app.evaluate(
      ({ webContents }, input) =>
        webContents
          .getAllWebContents()
          .find((c) => c.getURL().startsWith(input.origin))
          ?.sendInputEvent({ type: 'mouseMove', x: input.x, y: input.y }),
      { origin: home, x, y },
    );
  await move(200, 150);
  await expect.poll(async () => (await state()).pointer).toBe('inside');
  await move(200, 1);
  await expect.poll(async () => (await state()).pointer).toBe('top');
  await move(200, 60);
  await expect.poll(async () => (await state()).pointer).toBe('inside');
});

/** The small view with the captions, or null. */
const captions = () =>
  app.evaluate(async ({ BrowserWindow, WebContentsView }) => {
    const win = BrowserWindow.getAllWindows().find((w) => !w.getParentWindow())!;
    const children = win.contentView.children;
    for (const [index, child] of children.entries()) {
      if (!(child instanceof WebContentsView)) continue;
      if (!child.webContents.getURL().endsWith('/captions.html')) continue;
      return {
        onTop: index === children.length - 1,
        visible: child.getVisible(),
        bounds: child.getBounds(),
        text: (await child.webContents.executeJavaScript('document.body.innerText')) as string,
        bridge: (await child.webContents.executeJavaScript('typeof window.hostbridge')) as string,
        focused: child.webContents.isFocused(),
      };
    }
    return null;
  });

test('captions are drawn over the website, as plain text, and hide with it', async () => {
  await openBrowser();
  const rect = { x: 60, y: 260, width: 300, height: 60 };
  const show = (text: string) =>
    page.evaluate(
      ([r, t]) =>
        window.hostbridge.browser.setCaptions({
          rect: r as { x: number; y: number; width: number; height: number },
          compact: true,
          rows: [{ name: '', tone: 0, text: t as string }],
        }),
      [rect, text] as const,
    );
  await show('<img src=x onerror="document.title=1"> hello');
  await expect.poll(async () => (await captions())?.text).toContain('onerror');
  expect(await captions()).toMatchObject({
    onTop: true,
    visible: true,
    bounds: rect,
    bridge: 'undefined',
  });
  // The newest words win when many arrive at once.
  await Promise.all(['one', 'two', 'three'].map(show));
  await expect.poll(async () => (await captions())?.text).toContain('three');

  // A click on them does not take the keyboard away from the website, and a drag is reported.
  await page.evaluate(() => {
    const w = window as unknown as { drags: { dy: number; done: boolean }[] };
    w.drags = [];
    window.hostbridge.browser.onCaptionDrag((drag) => w.drags.push(drag));
  });
  await app.evaluate(({ webContents }) => {
    const c = webContents.getAllWebContents().find((x) => x.getURL().endsWith('/captions.html'))!;
    c.sendInputEvent({
      type: 'mouseDown',
      x: 20,
      y: 40,
      globalX: 400,
      globalY: 400,
      button: 'left',
    });
    c.sendInputEvent({
      type: 'mouseMove',
      x: 20,
      y: 20,
      globalX: 400,
      globalY: 380,
      button: 'left',
    });
    c.sendInputEvent({ type: 'mouseUp', x: 20, y: 20, globalX: 400, globalY: 380, button: 'left' });
  });
  const drags = () =>
    page.evaluate(() => (window as unknown as { drags: { dy: number; done: boolean }[] }).drags);
  await expect.poll(async () => (await drags()).at(-1)?.done).toBe(true);
  expect((await drags()).reduce((sum, drag) => sum + drag.dy, 0)).toBeLessThan(0);
  expect((await captions())?.focused).toBe(false);

  await page.evaluate(() => window.hostbridge.browser.setBounds(null));
  await expect.poll(async () => (await captions())?.visible).toBe(false);
  await page.evaluate((b) => window.hostbridge.browser.setBounds(b), BOUNDS);
  await expect.poll(async () => (await captions())?.visible).toBe(true);
  await page.evaluate(() => window.hostbridge.browser.setCaptions(null));
  await expect.poll(async () => (await captions())?.visible ?? false).toBe(false);
  await page.evaluate(() => window.hostbridge.browser.close());
  await expect.poll(captions).toBeNull();
});

test("without a test page the browser starts at the app's own home page", async () => {
  await app.close();
  await launch(false);
  await page.evaluate(() => window.hostbridge.browser.open());
  expect(await state()).toMatchObject({ open: true, home: true, url: '', canGoBack: false });
  const websites = () =>
    app.evaluate(({ session, webContents }) => {
      const browser = session.fromPartition('persist:hb-browser');
      return webContents.getAllWebContents().filter((c) => c.session === browser).length;
    });
  expect(await websites()).toBe(0); // no website process until one is opened

  await page.evaluate((b) => window.hostbridge.browser.setBounds(b), BOUNDS);
  await page.evaluate((url) => window.hostbridge.browser.navigate(url), home);
  await expect.poll(async () => (await view())?.visible).toBe(true);
  expect(await state()).toMatchObject({ home: false, canGoBack: true });

  await page.evaluate(() => window.hostbridge.browser.command('home'));
  await expect.poll(state).toMatchObject({ home: true, url: '', canGoBack: true });
  expect((await view())?.visible).toBe(false);
  await page.evaluate(() => window.hostbridge.browser.command('back'));
  await expect.poll(state).toMatchObject({ home: false, url: home });
  await page.evaluate((b) => window.hostbridge.browser.setBounds(b), BOUNDS);
  await expect.poll(async () => (await view())?.visible).toBe(true);
  await page.evaluate(() => window.hostbridge.browser.command('back'));
  await expect.poll(state).toMatchObject({ home: true });
});
