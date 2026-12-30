# Browser smoke tests

Run from the repository root with Node.js 24 and the project-pinned pnpm version.

```sh
pnpm install --frozen-lockfile
pnpm exec playwright install chromium
pnpm test:e2e
```

The command rebuilds the game and starts its production HTTP and WebSocket server on
`127.0.0.1:18788` for the duration of the suite. Leave that port free. To repeat tests against an
existing local build, use `pnpm exec playwright test`.

- The solo test navigates the menu, checks immediate deployment, uses driving and nitro input,
  toggles mute, and returns to the menu. Quick Play also checks auto-deployment in server state.
- The private-room test uses two independent browser contexts. Both players deploy, the guest
  receives the host's movement through the server, and the host sees the guest leave.
- The practice tests verify immediate deployment, the default arcade profile, and restoring
  nitro with `R` after driving. A second scenario enables the classic profile, collision target,
  and low graphics by URL, then drives into the target. Vehicle URL cases check the selected
  pickup and sports car's full-health HUD and model requests.
- The tests check for browser exceptions and console errors. The suite saves screenshots and
  silent WebM recordings in `test-results/`. A failed run also retains trace files for
  `pnpm exec playwright show-trace <trace.zip>`.

Chromium needs WebGL 2. Set `CARNAGE_SOFTWARE_WEBGL=1` for a software-rendered smoke run, or
set `CARNAGE_CHROMIUM` to an absolute Chromium executable path to try a local build. Software
rendering and video capture change frame timing. Use a separate hardware run when profiling.

## Capture and measure a preview

Run these commands from the repository root after installing Chromium. Close other GPU-heavy
work before collecting timings.

```sh
pnpm build
pnpm exec tsx e2e/capturePreview.ts
```

The command runs an independent production server on an available loopback port. It saves desktop
and compact menu captures, Scrapyard screenshots, and measurements in `test-results/preview/`.
The report identifies the WebGL renderer and records local navigation, model request timings
and payload sizes, and a six-second animation-frame sample. Pass `docs/preview` as a final
argument to refresh the published screenshots and measurements.

See Playwright's guides for [browser contexts](https://playwright.dev/docs/browser-contexts),
[video capture](https://playwright.dev/docs/videos), and
[starting a local test server](https://playwright.dev/docs/test-webserver).

## Full-round soak

Set `CARNAGE_SOAK=1` and run `pnpm exec playwright test e2e/soak.spec.ts` against a fresh
`pnpm build`. Allow about three minutes. The run drives and redeploys in real time and verifies
the timed Scrapyard cache, podium, map rotation, and persistence after a browser reload.
