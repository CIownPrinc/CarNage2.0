import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { serverMessage } from '../src/net/protocol';
import type { WorldSnapshot } from '../src/net/protocol';

function collectBrowserErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  return errors;
}

async function openGame(page: Page, playerName: string, path = '/'): Promise<void> {
  await page.goto(path, { waitUntil: 'domcontentloaded' });
  const name = page.getByRole('textbox', { name: 'Your name' });
  await expect(name).toHaveValue(/\S/);
  await name.fill(playerName);
}

async function deployStarter(page: Page, playerName: string): Promise<void> {
  await page.getByRole('button', { name: /free.*beetle/i }).click();
  await expectDriving(page, playerName);
}

async function expectDriving(page: Page, playerName: string): Promise<void> {
  await expect(page.locator('#shop')).toBeHidden();
  await expect(page.locator('#player-name')).toHaveText(playerName);
}

function nitroScale(page: Page): Promise<number> {
  return page.locator('#nitro-level').evaluate((level) => {
    return new DOMMatrix(getComputedStyle(level).transform).a;
  });
}

function watchSnapshots(page: Page): () => WorldSnapshot | undefined {
  let snapshot: WorldSnapshot | undefined;
  page.on('websocket', (socket) => {
    if (new URL(socket.url()).pathname !== '/ws') return;
    socket.on('framereceived', ({ payload }) => {
      if (typeof payload !== 'string') return;
      const data: unknown = JSON.parse(payload);
      const parsed = serverMessage.safeParse(data);
      if (parsed.success && parsed.data.type === 'state') snapshot = parsed.data.snapshot;
    });
  });
  return () => snapshot;
}

test('solo play deploys immediately, drives, boosts, mutes, and returns to the menu', async ({
  page,
}, testInfo) => {
  const errors = collectBrowserErrors(page);
  await openGame(page, 'Solo Driver');
  await page.screenshot({ path: testInfo.outputPath('menu.png') });
  await page.getByRole('button', { name: 'Play solo' }).click();
  await expectDriving(page, 'Solo Driver');

  await page.keyboard.down('KeyW');
  await page.keyboard.down('Shift');
  try {
    await expect.poll(() => nitroScale(page)).toBeLessThan(0.98);
    await page.screenshot({ path: testInfo.outputPath('solo-driving.png') });
  } finally {
    await page.keyboard.up('Shift');
    await page.keyboard.up('KeyW');
  }

  await page.keyboard.press('KeyM');
  await expect(page.getByRole('button', { name: 'Unmute sound' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Play solo' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('quick play deploys the starter in a public room', async ({ page }) => {
  const errors = collectBrowserErrors(page);
  const snapshot = watchSnapshots(page);
  await openGame(page, 'Quick Driver');
  await page.getByRole('button', { name: 'Quick play online' }).click();
  await expect(page.locator('#room-label')).toHaveText('Public room');
  await expectDriving(page, 'Quick Driver');
  const vehicle = () =>
    snapshot()?.contestants.find((contestant) => contestant.name === 'Quick Driver')?.vehicle;
  await expect.poll(vehicle).toMatchObject({ kind: 'beetle' });
  await page.getByRole('button', { name: 'Leave' }).click();
  await expect(page.getByRole('button', { name: 'Quick play online' })).toBeVisible();
  expect(errors).toEqual([]);
});

test.describe('practice yard', () => {
  test.use({
    viewport: { width: 1280, height: 720 },
  });

  test('deploys immediately with arcade handling and resets with R', async ({ page }, testInfo) => {
    const errors = collectBrowserErrors(page);
    await openGame(page, 'Practice Driver');
    await page.getByRole('button', { name: 'Practice driving' }).click();
    await expectDriving(page, 'Practice Driver');
    await expect(page.locator('#map-name')).toHaveText('Driving Yard');
    await expect(page.locator('#room-label')).toHaveText(/Practice.*Arcade.*R reset/);
    await expect(page.locator('#leaderboard')).not.toContainText('Ram Target');

    await page.keyboard.down('KeyW');
    await page.keyboard.down('Shift');
    try {
      await expect.poll(() => nitroScale(page)).toBeLessThan(0.9);
      await page.screenshot({ path: testInfo.outputPath('practice-driving.png') });
    } finally {
      await page.keyboard.up('Shift');
      await page.keyboard.up('KeyW');
    }
    expect(await nitroScale(page)).toBeLessThan(1);
    await page.keyboard.press('KeyR');
    await expect.poll(() => nitroScale(page)).toBe(1);
    await expectDriving(page, 'Practice Driver');
    expect(errors).toEqual([]);
  });

  test('applies the classic profile, collision target, and low graphics options', async ({
    page,
  }, testInfo) => {
    const errors = collectBrowserErrors(page);
    await openGame(page, 'Ram Driver', '/?handling=classic&target=1&graphics=low');
    await page.getByRole('button', { name: 'Practice driving' }).click();
    await expectDriving(page, 'Ram Driver');
    await expect(page.locator('#room-label')).toHaveText(/Practice.*Classic.*R reset/);
    await expect(page.locator('#leaderboard')).toContainText('Ram Target');
    const antialias = await page.locator('#arena').evaluate((arena) => {
      if (!(arena instanceof HTMLCanvasElement)) throw new Error('Missing arena canvas');
      return arena.getContext('webgl2')?.getContextAttributes()?.antialias;
    });
    expect(antialias).toBe(false);
    await page.screenshot({ path: testInfo.outputPath('practice-collision-target.png') });
    await expect(page.locator('#effects')).not.toContainText('Shield');
    await page.keyboard.down('KeyW');
    try {
      await expect(page.locator('#popups')).toContainText(/-\d+/);
      await page.screenshot({ path: testInfo.outputPath('practice-ram.png') });
    } finally {
      await page.keyboard.up('KeyW');
    }
    expect(errors).toEqual([]);
  });

  for (const [kind, health, modelFile] of [
    ['pickup', 120, 'derby-heavy-pickup.glb'],
    ['sportsCar', 70, 'derby-interceptor.glb'],
  ] as const) {
    test(`deploys the ${kind} requested by URL and loads its model`, async ({ page }, testInfo) => {
      const errors = collectBrowserErrors(page);
      const modelResponse = page.waitForResponse(
        (response) => new URL(response.url()).pathname === `/models/${modelFile}`,
      );
      await openGame(page, 'Practice Driver', `/?vehicle=${kind}`);
      await page.getByRole('button', { name: 'Practice driving' }).click();
      await expectDriving(page, 'Practice Driver');
      await expect(page.getByRole('img', { name: `Health ${health} of ${health}` })).toBeVisible();
      const model = await modelResponse;
      expect(model.ok()).toBe(true);
      expect(await model.finished()).toBe(null);
      await page.screenshot({ path: testInfo.outputPath(`practice-${kind}.png`) });
      expect(errors).toEqual([]);
    });
  }
});

test('two browser contexts join a private room and share live vehicle state', async ({
  browser,
  page: host,
  baseURL,
  viewport,
}, testInfo) => {
  if (!baseURL || !viewport) throw new Error('Missing browser test URL or viewport');
  const guestContext = await browser.newContext({
    baseURL,
    viewport,
    recordVideo: { dir: testInfo.outputPath('guest-video'), size: viewport },
  });
  try {
    const guest = await guestContext.newPage();
    const hostErrors = collectBrowserErrors(host);
    const guestErrors = collectBrowserErrors(guest);
    const guestSnapshot = watchSnapshots(guest);
    await openGame(host, 'Room Host');
    await openGame(guest, 'Room Guest');

    await host.getByRole('checkbox', { name: 'Fill empty seats with bots' }).uncheck();
    await host.getByRole('button', { name: 'Create a private room' }).click();
    const room = host.locator('#room-label');
    await expect(room).toHaveText(/^Private room .* code [A-Z0-9]{5}$/);
    const label = await room.innerText();
    const code = label.match(/code ([A-Z0-9]{5})$/)?.[1];
    if (!code) throw new Error(`Private room code missing from "${label}"`);
    await deployStarter(host, 'Room Host');

    await guest.getByRole('textbox', { name: 'Room code' }).fill(code);
    await guest.getByRole('button', { name: 'Join', exact: true }).click();
    await expect(guest.locator('#room-label')).toHaveText(label);
    await deployStarter(guest, 'Room Guest');

    const hostVehicle = () =>
      guestSnapshot()?.contestants.find((contestant) => contestant.name === 'Room Host')?.vehicle;
    const guestVehicle = () =>
      guestSnapshot()?.contestants.find((contestant) => contestant.name === 'Room Guest')?.vehicle;
    await expect.poll(hostVehicle).toMatchObject({ kind: 'beetle' });
    await expect.poll(guestVehicle).toMatchObject({ kind: 'beetle' });
    await expect(host.locator('#leaderboard')).toContainText('Room Guest');
    await expect(guest.locator('#leaderboard')).toContainText('Room Host');

    await host.keyboard.down('KeyW');
    try {
      await expect.poll(() => hostVehicle()?.forwardSpeed ?? 0).toBeGreaterThan(1);
    } finally {
      await host.keyboard.up('KeyW');
    }
    await host.screenshot({ path: testInfo.outputPath('private-room-host.png') });
    await guest.screenshot({ path: testInfo.outputPath('private-room-guest.png') });

    await guest.getByRole('button', { name: 'Leave' }).click();
    await expect(host.locator('#leaderboard')).not.toContainText('Room Guest');
    expect(hostErrors).toEqual([]);
    expect(guestErrors).toEqual([]);
  } finally {
    await guestContext.close();
  }
});
