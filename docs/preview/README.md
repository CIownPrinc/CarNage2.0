# Browser preview

These captures come from the local production build with the three detailed vehicle models. The
[original baseline](../baseline/) is available for comparison.

| Capture                                                                         | What it shows                                                                                          |
| ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| [Desktop menu](menu-1280x720.png)                                               | Updated menu and live Scrapyard backdrop at 1280×720                                                   |
| [Compact menu](menu-960x540.png)                                                | Wordmark and room actions fit at 960×540. The panel can scroll for status messages.                    |
| [Scrapyard](scrapyard-1280x720.png)                                             | The compact in a live solo match after automatic deployment                                            |
| [Vehicle selection](vehicle-select-1280x720.png)                                | The compact, pickup, and interceptor thumbnails in the private room shop                               |
| [Practice impact](practice-ram-1280x720.png) and [short video](ram-target.webm) | One ram using Classic handling, the optional stationary target, and Low graphics. The video is silent. |
| [Browser measurements](browser-measurements.json)                               | A single cold startup and six-second solo frame sample on hardware-accelerated Chromium                |

On the RTX 3050 Laptop GPU, the preview recorded a 16.9 ms p95 frame interval and no intervals at
or above 33.33 ms. The menu initialized in 2.44 seconds on the same loopback server. These figures
come from one run with recording disabled and describe the local hardware and solo window sampled.
