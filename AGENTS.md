# CarNage2.0 engineering guide

## Project context

- Start with [PROGRESS.md](PROGRESS.md) for the active phase, evidence, and open decisions. See [GAME_VISION.md](GAME_VISION.md) and [GAME_DESIGN.md](GAME_DESIGN.md) for goals and mechanics, [ROADMAP.md](ROADMAP.md) for dependencies and exit gates, and [ARCHITECTURE.md](ARCHITECTURE.md) for system boundaries and validation budgets.
- Development through Phases 2A–5 is authorized. Treat phase boundaries as internal quality checks, advance independently, and record provisional choices and verification in the relevant documents.
- Prioritize driving, collisions, the match loop, and stable browser performance. Compare to the reference captures and keep solo and online paths working. Record provenance and commercial-use rights for external assets.

## Workflow and collaboration

- Before implementation, trace the affected code, dependencies, configuration, and tests. Establish the baseline and distinguish existing debt from regressions.
- Work in small, playable increments. Compare useful alternatives, choose and document a provisional implementation, and preserve useful review paths. Optional human feedback can refine subsequent work.
- Own reversible engineering and creative decisions. Isolate consequential choices requiring input and continue independent work. Obtain explicit authorization for spending, public deployment, sharing private information, overwriting unrelated files, and destructive or difficult-to-reverse actions.
- Assign one owner per workstream and interface, integrate frequently, run the actual game, inspect captured evidence, and leave recoverable local checkpoints. Keep subjective enjoyment provisional until humans playtest.
- Explain new concepts from first principles with enough technical detail to follow the work. For meaningful bugs, explain the cause, impact, fix, and prevention. Report what was verified and what remains untested.
- Keep this guide, setup instructions, and relevant game and technical design notes current as decisions are made.

## Engineering

- Apply XP, Clean Code, Code Complete, and The Pragmatic Programmer. Use SOLID, DRY, KISS, and YAGNI where they improve the design. Prefer focused modules, clear names, simple control flow, and root cause fixes.
- Keep TypeScript strict. Define clear contracts, validate external inputs, and handle failures and edge cases explicitly. Avoid unnecessary `any`, unsafe casts, and suppressed errors. Keep comments for non-obvious reasoning, constraints, legal or compliance requirements, and actionable TODOs.
- Centralize meaningful defaults and tuning values near the systems that own them. Keep configuration, domain logic, presentation, and infrastructure separate. Keep secrets out of source and use appropriate logging and access controls.
- Prefer a modular monolith and maintained libraries. Evaluate quality, maintenance, security, compatibility, performance, necessity, cost, and lock-in before adding dependencies. Preserve working technology unless a migration has a demonstrated benefit.
- Use pnpm for JavaScript and TypeScript, uv for Python, and Turborepo if a JS or TS monorepo warrants it. If SQL is introduced, use an established data access library or ORM and parameterize raw queries.
- For ML work, compare established options using measured accuracy, latency, resources, cost, and maintainability. Make meaningful parameters tunable.

## Game development

- Keep the current browser stack unless requirements justify a change. Three.js renders the game, cannon-es handles physics, and Web Audio handles sound. For a future engine decision, compare suitable engines or frameworks such as Godot, Unity, Unreal, Three.js, and Babylon.js against platform, fidelity, performance, complexity, and cost. Use established systems where suitable instead of writing an engine.
- Keep gameplay, physics, rendering, input, audio, UI, and persistence separated where practical. Prefer composition and explicit state transitions. Add an ECS only when it solves a demonstrated problem. Avoid shared mutable state across systems.
- Preserve the fixed simulation timestep and shared `ArenaSession`. Solo play runs it locally. Online rooms run it on the server, which owns the game state. Clients send validated inputs and render snapshots.
- Prioritize responsive controls, readable feedback, player agency, and a fun core loop before expanding features. Keep movement, difficulty, AI, interaction distances, and camera behavior tunable.
- Organize and reuse licensed assets, materials, and components. Keep scale, lighting, and art direction consistent. Replace generic placeholders before release. Use sound, animation, and environmental detail to support gameplay.
- Set realistic targets for supported hardware. Measure CPU, GPU, memory, frame time, and loading before changing performance-sensitive systems. Consider pooling, instancing, culling, LOD, or asynchronous loading when measurements justify them.

## Quality checks

- Use Red, Green, Refactor for testable behavior and regressions. Cover normal cases, boundaries, and failures with focused unit and integration tests. Add browser or gameplay coverage where it catches a real gap. Never weaken assertions to hide a failure.
- Use `pnpm test`, `pnpm lint`, `pnpm typecheck`, and `pnpm build`. Husky and lint-staged check staged files, and CI should run formatting, lint, type checking, tests, and a production build. Recommend required checks and branch protection for `main`.
- Playtest player-facing changes. Check controls, collisions, camera, feedback, unusual actions, and both solo and online play where relevant. Verify round transitions, AI, economy, and persistence if touched. A build alone does not verify gameplay.
