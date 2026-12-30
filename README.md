# CarNage2.0

A demolition derby arena for the browser, inspired by the 2019 game Vehikill.io. Ram rivals with
your spiked bumper, earn coins, buy bigger vehicles. Play solo against bots or online with friends.

## CarNage 2.0 development

Start with the [roadmap](ROADMAP.md) and [current progress](PROGRESS.md). The [game vision](GAME_VISION.md),
[game design](GAME_DESIGN.md), and [architecture](ARCHITECTURE.md) describe the proposed overhaul and
the decisions still open. [AGENTS.md](AGENTS.md) records the engineering workflow.

## Run it

Use Node.js 24 and the pnpm version pinned in `package.json`.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Open http://localhost:5173. `pnpm dev` starts two things: the web page (Vite, port 5173) and the
game server (port 8787) that online rooms run on. Solo play needs only the page.

| Command             | What it does                                    |
| ------------------- | ----------------------------------------------- |
| `pnpm dev`          | Web page and game server, both with live reload |
| `pnpm test`         | All tests                                       |
| `pnpm typecheck`    | TypeScript, strict                              |
| `pnpm lint`         | ESLint                                          |
| `pnpm format:check` | Verify formatting with Prettier                 |
| `pnpm build`        | Production build of the page into `dist/`       |
| `pnpm start`        | Game server only (reads `.env` if present)      |

GitHub Actions runs formatting, lint, type checking, tests, and a production build on pull
requests and pushes to `main`. Require the **Quality checks** status check before merging to a
protected `main` branch.

## Controls

| Keys              | Action           |
| ----------------- | ---------------- |
| W A S D or arrows | Drive            |
| Shift or Space    | Nitro            |
| C                 | Handbrake slide  |
| 1 to 4            | Emotes           |
| M                 | Mute             |
| Esc               | Back to the menu |

Choose **Practice driving** for the repeatable local yard. Press **R** to reset the run. URL options
let you compare `?handling=classic`, add a parked collision target with `?target=1`, drive an
authored vehicle with `?vehicle=pickup` or `?vehicle=sportsCar`, and use `?graphics=low` to reduce
render scale and shadow cost. Combine options with `&`.

Solo and public quick play deploy the starter immediately. Private rooms keep manual vehicle
selection. Completing rounds records personal bests and mastery titles in the current browser.

Run `pnpm test:e2e` for the production Playwright checks. See the [browser testing runbook](e2e/README.md)
for installation, screenshots, and recordings, or the [development captures](docs/preview/README.md)
for an earlier checkpoint. To run the seeded collision report, use
`pnpm exec tsx src/dev/reportCombat.ts 513`.

## Playing online

- **Quick play** puts you in a public room with whoever else is looking, with bots in the spare
  seats.
- **Create a private room** gives you a five-character code to share. Bots are optional.
- A room holds eight vehicles and closes when its last player leaves.

## Putting it on the internet

One process serves both the page and the game connections:

```sh
pnpm build
# in .env (see .env.example):
#   HOST=0.0.0.0
#   STATIC_DIR=dist
#   ALLOWED_ORIGINS=https://your-address.example
pnpm start
```

Put it behind something that provides HTTPS (Caddy, nginx, or a host's load balancer), and set
`TRUST_PROXY=true` when you do. `ALLOWED_ORIGINS` must be the exact address players visit, or
their browsers will be refused.

A static host such as Vercel can serve `dist/` for Solo and Practice. The online modes need the game
server above, so on a static-only host they report that the server cannot be reached.

## How it is built

- `src/match`, `src/combat`, `src/vehicles`, `src/arena`, `src/bots`: the game rules and physics
  (cannon-es). No screen, no network.
- `src/session`: rounds, map rotation, and players coming and going. `ArenaSession` is the whole
  game; it runs in the browser for solo play and on the server for online play.
- `src/server`: the game server. It owns every room's simulation; clients only send their
  controls and requests, and everything they send is validated (`src/net/protocol.ts`).
- `src/render`, `src/hud`, `src/audio`, `src/menu`: what you see and hear (Three.js, plain DOM,
  Web Audio).

## Security notes

- The server decides everything: positions, damage, coins, and what you can afford.
- Every message is checked against a schema, size-limited, and rate-limited.
- Only pages from `ALLOWED_ORIGINS` may connect. Connections are capped per address and overall.
- Private room codes come from a cryptographic random source, and repeated wrong guesses from
  one address are locked out for a minute.
- There are no accounts, passwords, or API keys. `.env` is ignored by git; `.env.example` holds
  no real values.
