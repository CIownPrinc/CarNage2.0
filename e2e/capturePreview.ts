import assert from 'node:assert/strict';
import { access, mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { chromium } from '@playwright/test';
import type { Browser, Page } from '@playwright/test';
import { pino } from 'pino';
import { startGameServer } from '../src/server/gameServer';

const DESKTOP = { width: 1280, height: 720 };
const COMPACT = { width: 960, height: 540 };
const PLAYER = 'Preview Driver';
const SAMPLE_MS = 6_000;

async function openMenu(browser: Browser, origin: string, viewport: typeof DESKTOP) {
  const page = await browser.newPage({ viewport, deviceScaleFactor: 1 });
  const errors: string[] = [];
  page.setDefaultTimeout(20_000);
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  const response = await page.goto(origin, { waitUntil: 'domcontentloaded' });
  assert(response?.ok(), `Preview server failed to load the game page at ${origin}`);
  const readiness = await page.waitForFunction(() => {
    const fatal = document.querySelector('#fatal');
    if (fatal && getComputedStyle(fatal).display !== 'none') {
      throw new Error(fatal.textContent);
    }
    return document.querySelector<HTMLInputElement>('#name-input')?.value
      ? Math.round(performance.now())
      : false;
  });
  const menuReadyMs = await readiness.jsonValue();
  await page.getByRole('textbox', { name: 'Your name' }).fill(PLAYER);
  return { page, errors, menuReadyMs };
}

async function sampleFrames(page: Page) {
  const raw = await page.evaluate(async (durationMs) => {
    const longTasks: PerformanceEntry[] = [];
    const observer = new PerformanceObserver((list) => longTasks.push(...list.getEntries()));
    observer.observe({ type: 'longtask' });
    const start = performance.now();
    const intervals: number[] = [];
    let previous: number | undefined;
    await new Promise<void>((done) => {
      const ticker = {
        sample(now: number): void {
          if (previous !== undefined) intervals.push(now - previous);
          previous = now;
          if (now - start >= durationMs) done();
          else ticker.schedule();
        },
        schedule(): void {
          requestAnimationFrame((now) => {
            ticker.sample(now);
          });
        },
      };
      ticker.schedule();
    });
    const duration = performance.now() - start;
    longTasks.push(...observer.takeRecords());
    observer.disconnect();
    return {
      durationMs: Math.round(duration),
      intervals,
      longTasks: longTasks.filter((task) => task.startTime >= start).length,
    };
  }, SAMPLE_MS);
  const sorted = raw.intervals.sort((a, b) => a - b);
  const percentile = (share: number) =>
    Number(sorted[Math.ceil(sorted.length * share) - 1]?.toFixed(1));
  return {
    durationMs: raw.durationMs,
    intervals: sorted.length,
    p50FrameIntervalMs: percentile(0.5),
    p95FrameIntervalMs: percentile(0.95),
    worstFrameIntervalMs: percentile(1),
    intervalsAtOrAbove33Ms: sorted.filter((interval) => interval >= 1000 / 30).length,
    longTasks: raw.longTasks,
  };
}

async function browserDetails(page: Page) {
  return page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>('#arena');
    const gl = canvas?.getContext('webgl2');
    const renderer = gl?.getExtension('WEBGL_debug_renderer_info');
    const resources = performance
      .getEntriesByType('resource')
      .filter(
        (entry): entry is PerformanceResourceTiming => entry instanceof PerformanceResourceTiming,
      )
      .map((entry) => ({
        path: new URL(entry.name).pathname,
        status: entry.responseStatus,
        encodedBodyBytes: entry.encodedBodySize,
        responseEndMs: Math.round(entry.responseEnd),
      }))
      .filter((entry) => /\/(assets|models)\//.test(entry.path));
    const models = resources.filter((entry) => entry.path.startsWith('/models/'));
    return {
      graphics: gl && renderer ? String(gl.getParameter(renderer.UNMASKED_RENDERER_WEBGL)) : null,
      modelRequests: models.length,
      modelEncodedBodyBytes: models.reduce((bytes, entry) => bytes + entry.encodedBodyBytes, 0),
      resources,
    };
  });
}

async function captureDesktop(browser: Browser, origin: string, output: string) {
  const { page, errors, menuReadyMs } = await openMenu(browser, origin, DESKTOP);
  const player = page.locator('#player-name').filter({ hasText: PLAYER });
  await page.screenshot({ path: join(output, 'menu-1280x720.png') });
  const beforeClick = await page.evaluate(() => performance.now());
  await page.getByRole('button', { name: 'Play solo' }).click();
  await player.waitFor({ state: 'visible' });
  const deployed = await page.evaluate(() => performance.now());
  await page.screenshot({ path: join(output, 'scrapyard-spawn-1280x720.png') });

  await page.keyboard.down('KeyW');
  await page.keyboard.down('Shift');
  await page.waitForFunction(() => {
    const nitro = document.querySelector('#nitro-level');
    return nitro && new DOMMatrix(getComputedStyle(nitro).transform).a < 0.94;
  });
  await page.keyboard.up('Shift');
  await page.keyboard.up('KeyW');
  const sample = await sampleFrames(page);
  const playerStillDriving = await player.isVisible();
  if (!playerStillDriving) {
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Play solo' }).click();
    await player.waitFor({ state: 'visible' });
  }
  await page.screenshot({ path: join(output, 'scrapyard-1280x720.png') });
  assert.deepEqual(errors, []);
  const details = await browserDetails(page);
  await page.close();
  return {
    browser: browser.version(),
    viewport: '1280x720 at DPR 1',
    menuReadyMs,
    soloClickToNamedHudMs: Math.round(deployed - beforeClick),
    ...details,
    sample: { ...sample, playerStillDriving },
  };
}

async function captureCompact(browser: Browser, origin: string, output: string) {
  const { page, errors } = await openMenu(browser, origin, COMPACT);
  await page.screenshot({ path: join(output, 'menu-960x540.png') });
  const layout = await page.evaluate(() => {
    const [wordmark, lastControl] = ['h1', '[data-action=join]'].map((selector) => {
      const rect = document.querySelector(selector)?.getBoundingClientRect();
      if (!rect) throw new Error('Menu layout element missing');
      return { top: Math.round(rect.top), bottom: Math.round(rect.bottom) };
    });
    return {
      height: innerHeight,
      wordmark,
      lastControl,
      menuScrollHeight: document.querySelector('#menu')?.scrollHeight,
    };
  });
  assert.deepEqual(errors, []);
  await page.close();
  return layout;
}

const output = resolve(process.argv[2] ?? 'test-results/preview');
await access('dist/index.html');
await mkdir(output, { recursive: true });
const server = await startGameServer({
  host: '127.0.0.1',
  port: 0,
  trustProxy: false,
  allowedOrigins: [],
  staticDir: 'dist',
  logger: pino({ level: 'silent' }),
});

try {
  const browser = await chromium.launch({ channel: 'chromium', args: ['--mute-audio'] });
  try {
    const origin = `http://127.0.0.1:${server.port}`;
    const measurements = {
      method:
        'Local production build, full headless Chromium, fresh contexts and one unseeded solo Scrapyard run. Menu readiness is the first browser poll after DOMContentLoaded with a generated player name. Sampled six seconds of animation-frame intervals after briefly boosting. Startup and action times include automation overhead.',
      desktop: await captureDesktop(browser, origin, output),
      compactMenu: await captureCompact(browser, origin, output),
    };
    const json = `${JSON.stringify(measurements, null, 2)}\n`;
    await writeFile(join(output, 'browser-measurements.json'), json);
    process.stdout.write(json);
  } finally {
    await browser.close();
  }
} finally {
  await server.close();
}
