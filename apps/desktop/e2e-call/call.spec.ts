import { expect, test } from '@playwright/test';
import { launchClient, joinCall, mediaStats, ownerCreatesRoom, type Client } from './helpers';

test.describe('two app instances in one call', () => {
  let a: Client;
  let b: Client;

  test.beforeEach(async () => {
    a = await launchClient();
    b = await launchClient();
  });

  test.afterEach(async () => {
    await Promise.allSettled([a.app.close(), b.app.close()]);
  });

  test('both join, see and hear each other, over UDP, and leaving stops every track', async () => {
    const code = await ownerCreatesRoom(a.page, 'Alice');
    // Shown in groups like Meet; the plain code (what the API uses) is the same without hyphens.
    expect(code).toMatch(/^[2-9A-HJKMNP-Z]{3}-[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{3}$/);
    expect(code.replace(/-/g, '')).toMatch(/^[2-9A-HJKMNP-Z]{10}$/);
    await expect(a.page.getByText('Waiting for others')).toBeVisible();

    await joinCall(b.page, 'Bob', code);

    // Each side sees two tiles and the other person's name.
    for (const page of [a.page, b.page]) {
      await expect(page.getByLabel(/^(Video of |Your video)/)).toHaveCount(2);
    }
    await expect(a.page.getByLabel('Video of Bob')).toBeVisible();
    await expect(b.page.getByLabel('Video of Alice')).toBeVisible();

    // What is being sent is visible in the window (FR-11).
    await expect(a.page.getByRole('button', { name: 'Turn microphone off' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(a.page.getByRole('button', { name: 'Turn camera off' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    // Real video frames arrive: the remote <video> has dimensions.
    for (const [page, other] of [
      [a.page, 'Bob'],
      [b.page, 'Alice'],
    ] as const) {
      const video = page.getByLabel(`Video of ${other}`).locator('video');
      await expect
        .poll(() => video.evaluate((el: HTMLVideoElement) => el.videoWidth), {
          timeout: 20_000,
        })
        .toBeGreaterThan(0);
    }

    // Real audio and video packets keep arriving, and media runs over UDP.
    const first = await mediaStats(a.page);
    await a.page.waitForTimeout(2000);
    const second = await mediaStats(a.page);
    expect(second.audioBytes).toBeGreaterThan(first.audioBytes);
    expect(second.videoFrames).toBeGreaterThan(first.videoFrames);
    expect(second.localProtocols.length).toBeGreaterThan(0);
    expect(second.localProtocols.every((protocol) => protocol === 'udp')).toBe(true);

    // Opus with in-band FEC and RED are negotiated (REALTIME_ARCHITECTURE section 3).
    expect(second.sdp).toContain('opus/48000');
    expect(second.sdp).toContain('useinbandfec=1');
    expect(second.sdp).toContain('red/48000');

    // The page never ran into the Content-Security-Policy.
    for (const client of [a, b]) {
      expect(client.consoleErrors.filter((text) => /Content Security Policy/i.test(text))).toEqual(
        [],
      );
    }

    // Bob leaves: Bob is back at the join form, Alice is alone, and Bob has no live tracks left.
    const tracksBefore = await b.page.evaluate(
      () => (window as unknown as { __tracks: MediaStreamTrack[] }).__tracks.length,
    );
    expect(tracksBefore).toBeGreaterThanOrEqual(2); // microphone and camera
    // The call bar hides when idle; moving the mouse brings it back, as for a person.
    await b.page.mouse.move(200, 200);
    await b.page.mouse.move(220, 220);
    await b.page.getByRole('button', { name: 'Leave' }).click();
    await expect(b.page.getByLabel('Your name')).toBeVisible();
    await expect(a.page.getByLabel(/^(Video of |Your video)/)).toHaveCount(1);
    await expect(a.page.getByText('Waiting for others')).toBeVisible();

    const live = await b.page.evaluate(
      () =>
        (window as unknown as { __tracks: MediaStreamTrack[] }).__tracks.filter(
          (track) => track.readyState === 'live',
        ).length,
    );
    expect(live).toBe(0);
  });

  test('turning the camera off and on is visible and stops the track', async () => {
    const code = await ownerCreatesRoom(a.page, 'Alice');
    await joinCall(b.page, 'Bob', code);
    await expect(a.page.getByLabel(/^(Video of |Your video)/)).toHaveCount(2);

    await a.page.getByRole('button', { name: 'Turn camera off' }).click();
    await expect(a.page.getByRole('button', { name: 'Turn camera on' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    const liveVideo = await a.page.evaluate(
      () =>
        (window as unknown as { __tracks: MediaStreamTrack[] }).__tracks.filter(
          (track) => track.kind === 'video' && track.readyState === 'live',
        ).length,
    );
    expect(liveVideo).toBe(0);

    await a.page.getByRole('button', { name: 'Turn camera on' }).click();
    await expect(a.page.getByRole('button', { name: 'Turn camera off' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });
});
