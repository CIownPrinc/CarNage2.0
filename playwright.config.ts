import { defineConfig } from '@playwright/test';

const PORT = '18788';
const BASE_URL = `http://127.0.0.1:${PORT}`;
const SOFTWARE_GRAPHICS = process.env.CARNAGE_SOFTWARE_WEBGL === '1';
const CHROMIUM_EXECUTABLE = process.env.CARNAGE_CHROMIUM;

export default defineConfig({
  testDir: './e2e',
  outputDir: './test-results',
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  webServer: {
    command: 'node --import tsx src/server/main.ts',
    url: BASE_URL,
    env: {
      HOST: '127.0.0.1',
      PORT,
      STATIC_DIR: 'dist',
      ALLOWED_ORIGINS: BASE_URL,
      TRUST_PROXY: 'false',
    },
  },
  use: {
    baseURL: BASE_URL,
    channel: 'chromium',
    viewport: { width: 960, height: 540 },
    video: { mode: 'on', size: { width: 960, height: 540 } },
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
    launchOptions: {
      ...(CHROMIUM_EXECUTABLE ? { executablePath: CHROMIUM_EXECUTABLE } : {}),
      args: [
        '--mute-audio',
        ...(SOFTWARE_GRAPHICS ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : []),
      ],
    },
  },
});
