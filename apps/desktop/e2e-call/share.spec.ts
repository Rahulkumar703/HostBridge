import { expect, test } from '@playwright/test';
import { launchClient, joinCall, mediaStats, ownerCreatesRoom, type Client } from './helpers';

test.describe('screen share between two app instances', () => {
  let a: Client;
  let b: Client;

  test.beforeEach(async () => {
    a = await launchClient();
    b = await launchClient();
  });

  test.afterEach(async () => {
    await Promise.allSettled([a.app.close(), b.app.close()]);
  });

  test('owner shares, guest sees an offer, watches, owner stops, leaving leaves no capture track', async () => {
    // Record every track the screen capture hands to the page (the shared helper only sees getUserMedia).
    await a.page.evaluate(() => {
      const w = window as unknown as { __displayTracks: MediaStreamTrack[] };
      w.__displayTracks = [];
      const original = navigator.mediaDevices.getDisplayMedia.bind(navigator.mediaDevices);
      navigator.mediaDevices.getDisplayMedia = async (constraints) => {
        const stream = await original(constraints);
        w.__displayTracks.push(...stream.getTracks());
        return stream;
      };
    });

    const code = await ownerCreatesRoom(a.page, 'Alice');
    await joinCall(b.page, 'Bob', code);
    await expect(a.page.getByLabel(/^(Video of |Your video)/)).toHaveCount(2);

    // Owner: Share screen -> picker -> first source.
    await a.page.getByRole('button', { name: 'Share screen' }).click();
    const picker = a.page.getByRole('dialog', { name: 'Choose what to share' });
    await expect(picker).toBeVisible();
    const sourceButtons = picker.locator('ul button');
    await expect(
      sourceButtons.first(),
      'picker listed no screens or windows in this environment',
    ).toBeVisible({ timeout: 15_000 });
    await sourceButtons.first().click();
    await expect(a.page.getByRole('button', { name: 'Stop sharing', pressed: true })).toBeVisible({
      timeout: 20_000,
    });
    await expect(picker).toBeHidden();
    // Computer sound is shared by default: the capture holds one audio track next to the video.
    expect(
      await a.page.evaluate(() =>
        (window as unknown as { __displayTracks: MediaStreamTrack[] }).__displayTracks.map(
          (t) => t.kind,
        ),
      ),
    ).toEqual(expect.arrayContaining(['video', 'audio']));

    // Guest: the first share is auto-watched by design (callSession.ts autoWatched). Stop watching
    // to get the offer: text and a Watch button, and no share video until Watch is pressed.
    await expect(b.page.getByLabel('Screen share of Alice')).toBeVisible({ timeout: 20_000 });
    // Move first, like a person: the call bar comes back and the layout settles before the press.
    await b.page.getByLabel('Screen share of Alice').hover();
    await expect(b.page.getByRole('toolbar', { name: 'Call controls' })).toBeVisible();
    await b.page.waitForTimeout(500);
    await b.page.getByRole('button', { name: 'Stop watching' }).click();
    await expect(b.page.getByRole('button', { name: "Watch Alice's screen" })).toBeVisible({
      timeout: 15_000,
    });
    await expect(b.page.getByLabel('Screen share of Alice')).toHaveCount(0);
    expect(await b.page.locator('figure[aria-label^="Screen share of"] video').count()).toBe(0);
    const framesBefore = (await mediaStats(b.page)).videoFrames;

    await b.page.getByRole('button', { name: "Watch Alice's screen" }).click();
    const tile = b.page.getByLabel('Screen share of Alice');
    await expect(tile).toBeVisible();
    // The share's computer sound reaches the viewer and plays.
    const sound = b.page.locator('audio[data-testid^="share-audio-"]');
    await expect(sound).toHaveCount(1, { timeout: 20_000 });
    await expect
      .poll(() => sound.evaluate((el: HTMLAudioElement) => el.srcObject !== null), {
        timeout: 10_000,
      })
      .toBe(true);
    const video = tile.locator('video');
    await expect
      .poll(() => video.evaluate((el: HTMLVideoElement) => el.videoWidth), { timeout: 20_000 })
      .toBeGreaterThan(0);
    expect(await video.evaluate((el: HTMLVideoElement) => el.videoHeight)).toBeGreaterThan(0);
    await expect
      .poll(() => video.evaluate((el: HTMLVideoElement) => el.currentTime), { timeout: 15_000 })
      .toBeGreaterThan(0);
    await expect
      .poll(async () => (await mediaStats(b.page)).videoFrames, { timeout: 15_000 })
      .toBeGreaterThan(framesBefore);
    const t1 = await video.evaluate((el: HTMLVideoElement) => el.currentTime);
    await expect
      .poll(() => video.evaluate((el: HTMLVideoElement) => el.currentTime), { timeout: 10_000 })
      .toBeGreaterThan(t1);
    expect(await video.evaluate((el: HTMLVideoElement) => el.paused)).toBe(false);

    // Owner stops: the tile and the offer disappear.
    await a.page.getByRole('button', { name: 'Stop sharing', pressed: true }).click();
    await expect(b.page.getByLabel('Screen share of Alice')).toHaveCount(0, { timeout: 15_000 });
    await expect(b.page.getByRole('button', { name: "Watch Alice's screen" })).toHaveCount(0);
    await expect(a.page.getByRole('button', { name: 'Share screen' })).toBeVisible();

    // Share again, then leave while sharing: no live capture track may remain.
    await a.page.getByRole('button', { name: 'Share screen' }).click();
    await a.page
      .getByRole('dialog', { name: 'Choose what to share' })
      .locator('ul button')
      .first()
      .click();
    await expect(a.page.getByRole('button', { name: 'Stop sharing', pressed: true })).toBeVisible({
      timeout: 20_000,
    });
    await a.page.getByRole('button', { name: 'Leave' }).click();
    await expect(a.page.getByRole('region', { name: 'Call' })).toBeHidden();
    const live = await a.page.evaluate(() => {
      const w = window as unknown as {
        __displayTracks: MediaStreamTrack[];
        __tracks: MediaStreamTrack[];
      };
      return {
        captured: w.__displayTracks.length,
        live: [...w.__displayTracks, ...w.__tracks].filter((t) => t.readyState === 'live').length,
      };
    });
    expect(live.captured).toBeGreaterThanOrEqual(2);
    expect(live.live).toBe(0);

    for (const client of [a, b]) {
      expect(client.consoleErrors.filter((text) => /Content Security Policy/i.test(text))).toEqual(
        [],
      );
    }
  });

  test('sharing with the computer sound switched off sends video only', async () => {
    await a.page.evaluate(() => {
      const w = window as unknown as { __displayTracks: MediaStreamTrack[] };
      w.__displayTracks = [];
      const original = navigator.mediaDevices.getDisplayMedia.bind(navigator.mediaDevices);
      navigator.mediaDevices.getDisplayMedia = async (constraints) => {
        const stream = await original(constraints);
        w.__displayTracks.push(...stream.getTracks());
        return stream;
      };
    });
    const code = await ownerCreatesRoom(a.page, 'Alice');
    await joinCall(b.page, 'Bob', code);
    await a.page.getByRole('button', { name: 'Share screen' }).click();
    const picker = a.page.getByRole('dialog', { name: 'Choose what to share' });
    const sound = picker.getByRole('switch', { name: 'Share computer sound' });
    await expect(sound).toHaveAttribute('aria-checked', 'true');
    await sound.click();
    await expect(sound).toHaveAttribute('aria-checked', 'false');
    await picker.locator('ul button').first().click();
    await expect(a.page.getByRole('button', { name: 'Stop sharing', pressed: true })).toBeVisible({
      timeout: 20_000,
    });
    expect(
      await a.page.evaluate(() =>
        (window as unknown as { __displayTracks: MediaStreamTrack[] }).__displayTracks.map(
          (t) => t.kind,
        ),
      ),
    ).toEqual(['video']);
    await expect(b.page.getByLabel('Screen share of Alice')).toBeVisible({ timeout: 20_000 });
    await expect(b.page.locator('audio[data-testid^="share-audio-"]')).toHaveCount(0);
  });
});
