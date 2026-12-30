# CarNage 2.0 progress

## Current status

Phases 2A–2C are implemented. Phase 2D and Phase 3 integration are underway under autonomous authorization through Phase 5. The original evidence below remains the comparison baseline. [Current preview evidence](docs/preview/README.md) records the latest captured checkpoint.

## Implementation checkpoints

- **Rules.** A human join reclaims a bot seat immediately when the arena is full. Bots fill spare seats at the next round. Shared competition ranking gives tied drivers the same rank. Ties share the occupied podium prize slots equally, rounded down to whole coins.
- **Driving and camera.** Provisional Arcade tuning adds braking before reverse, faster low-speed steering, calibrated suspension, and rear handbrake slides. Classic remains available in Practice. Steering, suspension travel, and slip drive visible wheel poses, tire dust, and tire sound. Chase framing damps heading and look-ahead, retracts around arena obstacles, and follows the browser's reduced-motion preference for shake and FOV.
- **Controlled comparison.** An arcade starter traveling near 25 m/s stopped in 17.28 m and 1.38 s. Classic took 20.81 m and 1.67 s. The Arcade slide test held steering and handbrake for 0.7 s, exited at 12.06 m/s, and regained grip after release. These are flat-ground measurements, not human driving preferences.
- **Collisions and bots.** Collision damage requires an active front strike and meaningful closing speed. Lethal head-on exchanges resolve both hits before removing their vehicles. Shield-only hits do not claim fall credit. Bots lead moving targets briefly, avoid steering toward unsafe projected targets, and coast or withhold boost when their path is unsafe. Seed 513 produced 43.16 broadside damage, equal 55-damage mutual wrecks, and zero offensive hits when a reversing car pushed a parked bumper.
- **Playable entry and records.** Solo and public play deploy immediately. Private rooms retain manual selection. Practice exposes a repeatable yard, reset, optional collision target, and three vehicle trials. Match results record local damage and wreck records and milestone titles. Practice grants no career progress.
- **Presentation.** Three original Blender GLBs are loaded for the compact, pickup, and interceptor. Arena work adds an animated gantry, container stacks, workshops, pipework, tire wear, and packed-dirt materials. Updated HUD spacing, moderate camera motion, body dirt from damage, and graphics presets support comparative testing. Legacy vehicles still have primitive-model fallbacks.
- **Browser verification.** Repository-owned Playwright runs production builds, operates two independent browser contexts in one room, and captures screenshots and recordings. The first integrated five-test pass covered Solo and Quick Play deploy, Practice reset and ram, and shared private-room motion. The archived short RTX 3050 preview measured 16.9 ms p95 at 1280×720, compared with 16.8 ms before development. Cold menu wait was slower in that capture, and the revised startup path needs fresh comparison across repeated hardware runs.

## Completed and verified

- The previous setup imported the original from `CarNage.zip`. All 85 imported files matched the archive byte for byte before preproduction. See [ARCHITECTURE.md](ARCHITECTURE.md) for the shared simulation, rendering, physics, and networking.
- Node 24.24.0 and pnpm 11.13.0 ran the local checks. All 224 Vitest tests across 20 files passed on the preproduction run. In the previous setup a concurrent run timed out one capacity test, which passed in isolation.
- Chromium ran the production build locally. The solo smoke verified launch, the shop, starter deployment, keyboard driving and boost, and returning to the menu. The online smoke created a room in Chromium and joined it through a separate WebSocket client. Both participants deployed and saw shared world state. A two-browser attempt timed out loading the second page. Full two-browser and WAN coverage remain open.

## Browser baseline

| Scope                | Observation                                                                                                                                                                                                                                                                                         |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Local startup        | Menu ready in 724 ms in one fresh Chromium context. Solo click to selectable shop was 531 ms, and starter click to named HUD was 129 ms. Measurements include automation overhead.                                                                                                                  |
| Transfer             | The local production server sent 838,395 bytes of JavaScript and 24,530 bytes of CSS uncompressed. Vite reported about 226 kB gzip for the JavaScript and warned about the chunk size.                                                                                                              |
| Active desktop arena | Chromium 149 on Windows, Ryzen 7 6800H and RTX 3050 Laptop GPU via ANGLE D3D11, 1280×720 at DPR 1. A six-second Scrapyard sample had 360 frame intervals, p50 16.7 ms and p95 16.8 ms. It had no intervals at or above 33.33 ms, no long tasks, and no reported desktop browser errors or warnings. |
| Portrait layout      | At 390×844 with touch emulation, the clock and leaderboard overlapped, lower controls covered car status, and scroll width was 403 px. Menus accepted taps. The driving controls were keyboard-only.                                                                                                |
| First impression     | The active-round shop offers six cars while only the starter is affordable. Pit markings and pickup colors stand out. Simple vehicle shapes, repetitive facades, and a wide open foreground leave little sense of depth or orientation.                                                             |

Reviewed captures and data are available in the [desktop menu](docs/baseline/desktop-menu.png), [vehicle selection](docs/baseline/desktop-vehicle-select.png), [desktop driving](docs/baseline/desktop-solo.png), [portrait menu](docs/baseline/mobile-menu.png), [portrait driving](docs/baseline/mobile-solo.png), and [raw measurements](docs/baseline/browser-measurements.json).

The archived baseline is one short, unseeded solo sample on localhost. A repeat after scoping Tailwind's scan passed desktop and portrait smoke and again measured 16.8 ms p95, with slower startup at 936 ms. The generated CSS removed one unused utility relative to the reference build. Peak collisions, round transitions, long-session memory, integrated graphics, real phones, and other browser engines remain unmeasured. No gameplay recording was captured.

### Simulation baseline

Stepped the shared simulation at 60 Hz with seven bots, no humans, and seeded random inputs of 5 and 29. Each run covered Scrapyard, The Sinkhole, and Fault Line using the built-in coin carryover, map order, and respawn behavior. Across six rounds, the first damaging hit occurred after 2.5–6.8 seconds. There were 330 damaging hit events and 350 destruction events, of which 171 had no credited attacker. The Sinkhole logged 156 wrecks across its two rounds, compared with 79 in Scrapyard and 115 in Fault Line. Map rotation also changes the boss and carries coin balances forward, so the differences warrant matched-roster tests before attributing them to layout. These are bot-only observations on the tested runtime.

### Repeating the browser capture

1. Use Node 24 and pinned pnpm. Run `pnpm install --frozen-lockfile` and `pnpm build`.
2. Run `pnpm start` with `HOST=127.0.0.1`, `PORT=18788`, `STATIC_DIR=dist`, and `ALLOWED_ORIGINS=http://127.0.0.1:18788` set in the environment.
3. In a fresh Chromium context at 1280×720 DPR 1, capture the menu, shop, and live play. Hold W and Shift until the nitro gauge falls, then sample six seconds of `requestAnimationFrame` intervals and long tasks. Record hardware, renderer, resolution, and build. Repeat deployment in a 390×844 touch-emulated context for layout.
4. For online smoke, create a private room, join by code from another client, deploy both cars, and verify that each sees the other in the same arena.

The one-off Playwright probe is local to this machine at `$env:TEMP\carnage-browser-baseline.cjs`. Set `CARNAGE_PLAYWRIGHT` to an existing Playwright package and `CARNAGE_CHROMIUM` to a Chromium executable. The probe writes to `docs/baseline`, so preserve these reference captures before rerunning it. A pinned repository-owned smoke suite and stable visual fixtures are [Phase 2 work](ROADMAP.md).

## Baseline issues and current risks

| Priority | Evidence                                                                                                                                                           | Planned action                                                                                                               |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------- |
| P0       | Two players can deploy alongside seven bots in an arena with capacity eight. The test checks only after round rollover.                                            | Resolved with immediate bot-seat reclaim and a pre-rollover regression.                                                      |
| P1       | The live leaderboard shares ranks for ties, while podium placement and payouts split them by ordering.                                                             | Resolved with shared ranks, stable ordering, and split payouts.                                                              |
| P1       | The only affordable car at first entry is one of six choices in a shop shown during an active round.                                                               | Solo and Quick Play now auto-deploy. Continue measuring first engagement and redeploy time.                                  |
| P1       | Camera shake and FOV variation lack comfort settings. The portrait HUD overlaps.                                                                                   | The browser preference reduces shake, FOV changes, and damage flash. Touch driving remains outside the first target.         |
| P1       | Boot generates six live thumbnails and runs bots behind the menu. The map replacement path detaches vehicles and pickups without a visible disposal path for them. | Thumbnails are on demand and the runtime disposes per-spawn resources. Repeated-round memory and integrated GPU remain open. |
| P1       | Online steering waits for authoritative snapshots and interpolation.                                                                                               | Measure input-to-feedback and collision readability under representative delay before adding prediction.                     |
| P2       | Streak rewards, buying power, and podium payouts can reinforce a lead. Human impact is unmeasured.                                                                 | Compare with balanced vehicle roles and test late-join viability and voluntary replay.                                       |
| P2       | Existing vehicle tuning is attributed in code to the original reference game.                                                                                      | Develop original tuning and asset identities, with recorded provenance.                                                      |

## Working direction and review items

| Decision                    | Recommendation                                                                          | Why it matters                                                                                    |
| --------------------------- | --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Supported devices and input | Desktop browser with keyboard and an integrated-graphics reference tier.                | Touch requires its own controls and layout. Gamepad affects input tuning and QA.                  |
| Handling feel               | Weighty arcade with quick corrections and a recoverable slide.                          | Sets speed and braking ranges, arena scale, camera, and bots.                                     |
| Visual tone                 | Stylized industrial derby with recognizable silhouettes and strongly marked hazards.    | Sets the first model, material, and environment pilot.                                            |
| First audience              | Solo players and private groups using one respawning free-for-all ruleset.              | Public competition would bring matchmaking, network quality, and population requirements forward. |
| What to preserve from 1.0   | Keep quick entry, ramming, boost, and improvised hazard moments as starting hypotheses. | Favorite or frustrating moments can change the prototype comparison and economy experiment.       |

The full solo round, including the central cache, podium, map rotation, and saved results, passed on a fresh production build. Solo also ran from a static-only host.

Next action: compare startup and crowded-match performance across repeated hardware runs, and polish the benchmark deficiencies before expanding the roster or arena rotation. Human preferences remain review items. [ROADMAP.md](ROADMAP.md)
