import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vitest/config';

/** Where `pnpm dev` runs the game server. Must match the server's default PORT. */
const DEV_GAME_SERVER = 'ws://127.0.0.1:8787';

export default defineConfig({
  plugins: [tailwindcss()],
  server: {
    port: 5173,
    strictPort: true,
    // In development the page and the game server are separate processes, so the page's
    // game connections are forwarded. In production one server answers both.
    proxy: { '/ws': { target: DEV_GAME_SERVER, ws: true } },
  },
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
});
