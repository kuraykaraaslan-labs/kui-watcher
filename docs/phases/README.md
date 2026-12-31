# Phases

Each phase ends with something that works and can be shown. A phase starts only after the owner approves it, and is done
only when every line under "Done when" has been checked for real.

| # | Phase | Result | Depends on | Status |
|---|---|---|---|---|
| 0 | [Proof](00-proof.md) | The risky assumptions are measured | - | Planned |
| 1 | [Foundation](01-foundation.md) | You can sign in to an empty panel | - | Planned |
| 2 | [Schedule and uptime](02-schedule-and-uptime.md) | Sites are checked, each at its own interval | 1 | Planned |
| 3 | [Incidents and alerts](03-incidents-and-alerts.md) | One message when it fails, one when it is back | 2 | Planned |
| 4 | [Installation](04-installation.md) | It runs outside, and somebody watches the watcher | 3 | Planned |
| 5 | [Changes in pages](05-changes-in-pages.md) | You see what changed on a page of others | 0, 2, 3 | Planned |
| 6 | [Feeds, values and versions](06-feeds-values-versions.md) | New entries, prices, releases | 5 | Planned |
| 7 | [Pages that need a browser](07-browser.md) | Pages built by JavaScript can be followed | 5 | Planned |
| 8 | [Certificates, names and jobs](08-certificates-names-jobs.md) | Warnings before something ends, and about what did not happen | 3 | Planned |
| 9 | [A second place](09-second-place.md) | "Down" is said only when two places agree | 4 | Planned |
| 10 | [History and status page](10-history-and-status-page.md) | Uptime over months; a page to share | 3 | Planned |
| 11 | [Connections](11-connections.md) | kui-deployer, webhooks and an API | 4 | Planned |

**First useful version:** phases 1 to 4 (uptime), then 5 and 6 (changes). 7 to 11 can follow in any order.
