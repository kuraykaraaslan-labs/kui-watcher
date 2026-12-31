# Phases

Each phase ends with something that works and can be shown. A phase starts only after the owner approves it, and is done
only when every line under "Done when" has been checked for real.

| # | Phase | Result | Depends on | Status |
|---|---|---|---|---|
| 0 | [Proof](00-proof.md) | The risky assumptions are measured | - | Measured, 31 December 2026; the two days with pages of others wait for the list of pages |
| 1 | [Foundation](01-foundation.md) | You can sign in to an empty panel | - | Built, 31 December 2026 |
| 2 | [Schedule and uptime](02-schedule-and-uptime.md) | Sites are checked, each at its own interval | 1 | Built, 31 December 2026; the run of a full day is not over |
| 3 | [Incidents and alerts](03-incidents-and-alerts.md) | One message when it fails, one when it is back | 2 | Built, 31 December 2026; real messages through Telegram, Slack, WhatsApp and calls wait for the accounts |
| 4 | [Installation](04-installation.md) | It runs outside, and somebody watches the watcher | 3 | Installed, 31 December 2026; the watchman and the week without a false alert are still to come |
| 5 | [Changes in pages](05-changes-in-pages.md) | You see what changed on a page of others | 0, 2, 3 | Built, 31 December 2026; the week with real pages waits for phase 0 |
| 6 | [Feeds, values and versions](06-feeds-values-versions.md) | New entries, prices, releases | 5 | Built, 31 December 2026; a real change of a real site for each kind is still awaited |
| 7 | [Pages that need a browser](07-browser.md) | Pages built by JavaScript can be followed | 5 | Built, 31 December 2026; tried in a test machine, not yet for a week |
| 8 | [Certificates, names and jobs](08-certificates-names-jobs.md) | Warnings before something ends, and about what did not happen | 3 | Built, 31 December 2026 |
| 9 | [A second place](09-second-place.md) | "Down" is said only when two places agree | 4 | Built, 31 December 2026; tried in a test machine, not yet on a real server |
| 10 | [History and status page](10-history-and-status-page.md) | Uptime over months; a page to share | 3 | Built, 31 December 2026 |
| 11 | [Connections](11-connections.md) | kui-deployer, webhooks and an API | 4 | Built, 31 December 2026; kui-deployer itself does not answer yet |
| 12 | [Server health](12-server-health.md) | A small agent tells how each server and its services are | 4 | Built, 31 December 2026; tried on real services in a test machine, a week on a real server is still to come |
| 13 | [Firewall and network](13-firewall-and-network.md) | Open is what should be open, and nothing else | 5, 12 | Built, 31 December 2026; tried in a test machine, not yet with a provider |
| 14 | [Security events](14-security-events.md) | Logins, keys and important files are watched | 12, 13 | Built, 31 December 2026; a real week is still to come |
| 15 | [Control room](15-control-room.md) | What runs where, and what changed before it failed | 11, 12 | Built, 31 December 2026; real outages are still to come |

**Order:** 1 to 4 make the first useful version (uptime). Then two ways lead on, and either can go first: 5 and 6 (changes on
pages of others), or 12 and 13 (own servers). 13 needs only the comparison of phase 5. Phase 15 comes last, because it
joins what the others know; 7 to 11 can follow at any time.
