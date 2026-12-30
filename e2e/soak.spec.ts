import { setTimeout as delay } from 'node:timers/promises';
import { expect, test } from '@playwright/test';

test.use({ video: 'off', viewport: { width: 1280, height: 720 } });

test('plays a full solo round, saves the result and can redeploy on the next arena', async ({
  page,
}, testInfo) => {
  test.skip(process.env.CARNAGE_SOAK !== '1', 'Opt-in three-minute real-time soak');
  test.setTimeout(270_000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.getByRole('textbox', { name: 'Your name' }).fill('Soak Driver');
  await page.getByRole('button', { name: 'Play solo' }).click();
  await expect(page.locator('#player-name')).toHaveText('Soak Driver');

  const podium = page.locator('#podium');
  const shop = page.locator('#shop');
  const cacheCallout = page.locator('#banner');
  let sawCache = false;
  let nextImage = false;
  let passes = 0;
  while (!(await podium.isVisible())) {
    if (await shop.isVisible()) {
      await shop.getByRole('button', { name: /free.*beetle/i }).click();
    }
    sawCache ||= /central cache/i.test((await cacheCallout.textContent()) ?? '');
    if (sawCache && !nextImage) {
      nextImage = true;
      await page.screenshot({ path: testInfo.outputPath('late-scrapyard.png') });
    }
    const turn = passes++ % 5 < 2 ? 'KeyD' : 'KeyA';
    await page.keyboard.down('KeyW');
    await page.keyboard.down(turn);
    await delay(800);
    await page.keyboard.up(turn);
    await delay(400);
    await page.keyboard.up('KeyW');
  }

  await expect(podium).toBeVisible();
  expect(sawCache).toBe(true);
  await expect(page.locator('#podium-performance')).toContainText('best');
  await page.screenshot({ path: testInfo.outputPath('podium.png') });
  await expect(page.locator('#map-name')).toHaveText('The Sinkhole', { timeout: 15_000 });
  await shop.getByRole('button', { name: /free.*beetle/i }).click();
  await expect(page.locator('#player-name')).toHaveText('Soak Driver');
  await page.keyboard.press('Escape');
  await expect(page.locator('#career-summary')).toContainText('Best round');
  await page.reload();
  await expect(page.locator('#career-summary')).toContainText('Best round');
  expect(errors).toEqual([]);
});
