# CarNage 2.0 roadmap

Phases 2A–5 are authorized. Advance through internal quality checks, continue independent work when a dependency is blocked, and preserve playable local checkpoints and captured evidence. Keep a working solo match and online room throughout development.

## 1. Audit and preproduction

**Priority P0.** Record the original source and test baseline, inspect the browser game at representative viewports, and preserve screenshots and measurements. Establish what the current technology already delivers and what evidence would justify migration. Use the decision list in [PROGRESS.md](PROGRESS.md) to close the product choices that constrain the prototype.

**Exit.** Completed. The working scope is desktop keyboard, weighty arcade driving, stylized industrial Scrapyard, and a respawning free-for-all for solo, private, and public play. Exact tuning and business model remain review items.

## 2. Core gameplay prototype

| Order | Work                                                                                                                                                                                                                                      | Depends on                                | Evidence to advance                                                                                                                                                                                                                                 |
| ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2A    | Baseline protection and repeatable test entry points. Add a regression for mid-round capacity, specify tie behavior, establish a seedable driving yard and collision harness, and create a durable solo and online browser smoke command. | Working direction and existing simulation | A seed reproduces scenario setup and expected outcomes within documented tolerances. Solo controls and deployment, plus two participants sharing an online room, are repeatable.                                                                    |
| 2B    | Tune one starter car, keyboard input, chase camera, braking, grip, boost, slide recovery, and low-speed escape. Compare two short handling presets.                                                                                       | 2A driving yard and measurements          | Compare maneuvers and choose a provisional preset. Keep both available. Verify camera behavior at speed and in reverse.                                                                                                                             |
| 2C    | Tune impact rules, severity feedback, damage direction, spawn protection, and comeback after a wreck. Include head-on, glancing, rear, aerial, high-speed, repeated-contact, and trapping cases.                                          | 2B initial handling envelope              | Repeated scenarios produce understandable results. A new driver can explain a hit and a loss. Online play shows the same authoritative outcome. Consider a physics comparison only if a measured gap remains.                                       |
| 2D    | Graybox one arena, tune bot pursuit and recovery, and play a complete timed match with a starter and placeholder role variants. Test spawn, respawn, score comprehension, and requeue.                                                    | 2B and 2C                                 | Players find action, can get back after a wreck, can explain the score, and show interest in a rematch with progression disabled. Compare time to first engagement, idle time, respawn downtime, and repeat collisions to a same-scenario baseline. |

**Exit.** A complete prototype match runs in solo and online play. Compare driving and combat traces, camera footage, and pacing measures. Select a provisional direction before locking car rigs and arena dimensions. Record remaining questions for first-time human playtests.

## 3. Polished benchmark arena and vertical slice

- **Asset pilot** runs alongside the prototype when scale and attachment contracts are defined. Export one starter vehicle with named wheel and damage anchors and one arena kit from editable sources. Prove loading, lighting, disposal, silhouette, and frame cost in the actual game. Keep the collision rig independently tuned.
- **Representative match** depends on the prototype exit and asset pilot. Ship one near-final arena and roughly three distinct roles. Integrate wheel animation, lightweight visual damage, clear impact audio, an accessible HUD and camera settings, short onboarding, podium, and a fast rematch. Use one representative post-match reward with a clear path to play again.
- **Online and performance pass** runs alongside integration. Preserve the authoritative simulation. Test private joins, drop behavior, input-to-feedback under latency, sustained server ticks and bandwidth, scene lifetime, cold start, and repeated rounds. Establish low and standard settings before evaluating extra effects.
- **Exit**. Review a recorded complete match, screenshots, match metrics, frame times on named desktop tiers, browser smoke coverage, and licensing records. Test crowded impacts and poor network conditions. Publish actual results against [ARCHITECTURE.md](ARCHITECTURE.md) budgets. Continue once objective criteria hold and retain human enjoyment and accessibility findings as separate validation.

## 4. Content and service expansion

Expand in small batches after objective slice criteria support expansion. Create a second arena with a new routing and risk pattern to prove the asset pipeline generalizes. Add vehicles only where each fills a distinct role. Prioritize shareable invite links, party or rematch improvements, and cosmetic rewards where playtest demand supports them. Persistent mastery and careers require an account, privacy, save integrity, and maintenance decision. Add a second public playlist only after measuring population, wait times, and demand.

**Exit.** Each batch shows a concrete improvement in variety, friend discovery, or replay intent. Solo and low-population matches remain playable. Production costs and operational ownership are understood before permanent online services are added.

## 5. Release readiness

Run repeatable balance simulations, browser and input accessibility checks, network degradation tests, and long-run client/server stability tests. Playtest onboarding and repeated sessions. Confirm asset provenance, deployment and rollback, observability, data handling, moderation needs, and hosting and support expectations. Review packaging and any commerce choices separately.

**Exit.** Release only after a named device/browser matrix and play modes meet recorded build, performance, and reliability gates. Playtest evidence supports the audience, and launch operating costs and ownership are agreed.

## Dependencies and commissioning

- Handling sets the ranges for arena dimensions, bot steering, camera travel, and collision scenarios. Final driving and collision tuning precede production asset rigs, detailed props in combat lanes, and broad vehicle balancing.
- Arena metrics and interface sketches can evolve in parallel with vehicle tuning. Once interfaces are stable, commission asset/material work, visual and audio feedback, HUD, and network/performance measurement with clear ownership.
- For delegated implementation, assign one owner per subsystem and its files. Agree on data contracts, art scale, test seeds, and acceptance evidence before branching into parallel changes. Integrate through the shared match and browser entry points. Use an independent review for major gameplay, architecture, and performance gates.
- Collect private, opt-in playtest feedback and minimal event data before designing long-term retention systems. A rematch choice without rewards is an early signal. Larger claims about retention or monetization require actual cohort and cost data.
