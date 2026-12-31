# Architecture

## 1. Scope

**It does**
- check addresses at an interval of their own and decide, without false alarms, whether they are up;
- open an incident when something fails, and close it when it works again;
- follow pages of other people and show what changed in them, word by word;
- notice what did *not* happen: a backup that did not arrive, a job that did not run;
- write by e-mail and at least one way that does not depend on the owner's own mail server;
- keep uptime, response times and changes as a history.

**It does not** (on purpose): teams and tenants, log or metric collection, load tests, getting past captchas or logins of
other people's sites, crawling whole sites.

## 2. Words

| Word | Means |
|---|---|
| **Site** | A name and an address, with tags. Groups watches that belong together |
| **Watch** | One question about a site, with its own interval, limits and recipients. A site can have several: "is it up" every minute and "did the price list change" every six hours |
| **Check** | One run of a watch, with its result and duration |
| **Incident** | From the confirmed failure to the confirmed recovery |
| **Snapshot** | What a page said at one time, after cleaning. Stored only when it differs from the one before |
| **Change** | The difference between two snapshots |

### Kinds of watch

| Kind | Question | Phase |
|---|---|---|
| `HTTP` | Does it answer with the right status, in time, with the expected text? | 2 |
| `PAGE` | Did the text of a page, or one part of it, change? | 5 |
| `FEED`, `SITEMAP` | Is there a new entry or a new page? | 6 |
| `VALUE` | Did a value (JSON, number, price) change or cross a limit? | 6 |
| `FILE`, `RELEASE` | Is there a new file, or a new version on GitHub or npm? | 6 |
| `CERTIFICATE`, `DOMAIN` | How many days are left? | 8 |
| `TCP`, `DNS` | Does the port answer, does the record say what it should? | 8 |
| `HEARTBEAT` | Did the job report in time? The job calls us | 8 |

## 3. Where it runs

**Never on the machine that it watches.** It needs a small server elsewhere: one container or a few systemd units.

```
 owner ──HTTPS──> watcher-web      Next.js: panel and API
                  watcher-worker   scheduler, decisions, alerts
                  watcher-fetcher  the only process that opens strangers' addresses
                  PostgreSQL       everything, also the schedule
                  a second place   confirms failures, and watches the watcher (phases 4 and 9)
```

The panel, the worker and the fetcher are one code base. The fetcher runs as a user of its own, without the database
password and without a way into private networks (section 7).

**Stack:** Next.js, React, strict TypeScript, TypeORM, zod, Tailwind, Vitest and kui-react, with the conventions of
kui-deployer. No Redis: a few hundred watches are a small table with an index, and one service less can fail.

## 4. The schedule

- Each watch has either an **interval** (30 seconds to 30 days) or **times** (cron with a time zone, "weekdays at 9").
  The shortest interval is 30 seconds for own sites and 5 minutes for other people's.
- `nextCheckAt` in the database is the truth. The worker takes what is due with `FOR UPDATE SKIP LOCKED` and a lease, so
  a crash loses nothing and nothing runs twice at once.
- The next time is counted from the planned time, not from the end of the check, so a watch does not drift. A fixed
  shift per watch keeps them from all starting in the same second.
- After a downtime of the watcher missed checks are **not** caught up. The gap is stored as "not measured".
- A page can have a quicker rhythm for a while: "every 5 minutes until Friday, then daily again".
- One slow address never delays another: a limit for all, and one connection at a time per foreign host.

## 5. Is it up?

```
 UP ──failure──> SUSPECT ──again after 10 s and 20 s, all fail──> DOWN ──two successes──> UP
                    └──one succeeds──> UP, noted as a short failure
```

- **Before "down" is said:** is our own network there? Two unrelated references are asked. If they fail as well, the
  result is "not measured" and no alert is sent. From phase 9 a second place has to agree.
- **Slow** is its own state with a limit per watch, judged over several checks and not by one.
- **Uptime** is time in state, not the share of good checks: `up / (up + down)`. Time not measured and planned
  maintenance are left out, and shown.
- **One cause, one message.** Watches can depend on another one (all sites of a server on that server). If five fail
  together, one message names five.
- The reason is stored at the first failure: name not found, refused, timeout and in which step, certificate, status, text
  missing; with the status, headers and the first 2 KB of the answer.

## 6. Is there something new?

Most of the work here is to stay quiet about what does not matter.

```
 fetch ─> usable? ─> extract ─> clean ─> same as before? ─> confirm ─> compare ─> rules ─> tell
```

1. **Fetch** politely: `If-None-Match` and `If-Modified-Since`, so an unchanged page costs the other side almost nothing.
2. **Usable?** An error page, a login, a captcha or an almost empty answer is **not a change**. The watch becomes `BLOCKED`
   or `BROKEN` and says so once.
3. **Extract** the whole readable text, or one part by CSS selector, or a JSON path. If the selector no longer finds
   anything, the watch is `BROKEN`: a silent watch must never look like an unchanged page.
4. **Clean:** scripts, styles, hidden parts, spaces, tracking parameters, and whatever the owner ignores by pattern.
5. **Learn the noise.** When a watch is made, the page is fetched three times. What differs between them (a clock, a
   visitor counter, "related articles") is shown and offered to be ignored.
6. **Confirm** a change with a second fetch, so that a half-loaded page or an A/B test is not reported.
7. **Rules** of the watch: any change; only added text; contains or no longer contains a word; at least so many words;
   a number above, below, or changed by so many percent.
8. **Tell:** now, or collected once a day or week, with the difference in the message itself.

If a page has a feed, that is offered instead of the page: it is exact and lighter for both sides. The first
snapshot is only the starting point and sends nothing. For pages that only exist after JavaScript ran, phase 7 adds a browser.

**Manners:** a `User-Agent` that says what it is; `Retry-After` obeyed; longer pauses after 403, 429 and 5xx; `robots.txt`
respected by default, and shown when it says no. Nothing pretends to be a person and nothing gets around a block.

## 7. Security rules

- **Addresses are input of strangers.** The fetcher resolves the name itself, refuses private, loopback, link-local and
  VPN addresses (IPv4, IPv6 and mapped ones), connects to exactly the address it checked, and does it again for every
  redirect. The firewall refuses the same for its user, in case the code is wrong.
- A target inside the owner's network must be named in a settings file on the server, not in the panel.
- Limits for each fetch: 20 seconds, 5 MB after unpacking, 5 redirects.
- **Foreign pages are never shown as HTML** in the panel or in a mail; only as text.
- Patterns of the owner run with a time limit, so one bad expression cannot stop the worker.
- Headers and passwords of a watch are encrypted, never logged, and never sent to another host after a redirect.
- A heartbeat address is a secret: only its hash is stored, and it answers the same for a wrong one.
- Sign-in through the owner's single sign-on. Every page and every route needs it, except health, heartbeats and a
  published status page.

## 8. Data

| Table | Holds | Kept |
|---|---|---|
| `site`, `watch` | What is wanted, and the current state | Until deleted |
| `check` | Every result: time, state, duration of each step, reason | 14 days, one partition per day |
| `check_hour`, `check_day` | Uptime, median and 95th percentile | 90 days; always |
| `incident` | Start, end, cause, messages sent | Always |
| `snapshot` | Cleaned text, compressed, by hash | The last 50 per watch, and those with a change that was kept |
| `change` | From, to, amount, read or not | Always |
| `channel`, `delivery` | Ways to tell somebody, and whether it arrived | Deliveries 90 days |

100 watches every minute are 144,000 small rows a day, about 2 million in 14 days.

## 9. Decisions

| # | Decision | Why |
|---|---|---|
| D1 | A program of its own, not a page of kui-deployer | The deployer goes down together with what it runs |
| D2 | Not a module of next-boilerplate, although its `observability` can do much of this | That needs the whole platform with tenants, roles and Redis. Its tried parts (checks, assertions, state machine, certificate and domain lookups) are the model and are taken over where they fit |
| D3 | PostgreSQL only | See section 3 |
| D4 | Uptime and changes in one program | The same schedule, fetcher, alerts and panel; only the decision differs |
| D5 | Text comparison before screenshots | It says what changed, is cheap and is not disturbed by fonts and advertisements |
| D6 | No artificial intelligence in the first version | Rules are predictable and free. A short summary of long changes can be added later |

## 10. Open questions

| # | Question | Needed before | Proposal |
|---|---|---|---|
| Q1 | Where it runs | Phase 4 | A small server outside the network that is watched |
| Q2 | Name of the panel | Phase 4 | `watch.` in front of the owner's domain |
| Q3 | The way to tell that does not need the own mail server | Phase 3 | Telegram or ntfy on the phone |
| Q4 | Licence. The repository is public, and without one nobody else may use the code | Phase 1 | Apache 2.0 like kui-react, or make the repository private. Parts taken over from private repositories become public with it |
| Q5 | Which pages of others come first | Phase 0 | Five to ten real ones, to measure the noise with |
