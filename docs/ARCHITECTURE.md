# Architecture

## 1. Scope

**It does**
- check addresses at an interval of their own and decide, without false alarms, whether they are up;
- open an incident when something fails, and close it when it works again;
- follow pages of other people and show what changed in them, word by word;
- notice what did *not* happen: a backup that did not arrive, a job that did not run;
- write by e-mail and at least one way that does not depend on the owner's own mail server;
- keep uptime, response times and changes as a history;
- know how the owner's servers are: load, memory, disks, services, updates, backups, power;
- notice when a firewall, an open port, a login or an important file is not as it was agreed;
- bring all of it together: what runs where, what depends on what, and what changed just before something failed.

**It does not** (on purpose): teams and tenants, collecting whole logs, running commands on servers, load tests, getting past captchas or logins of
other people's sites, crawling whole sites.

## 2. Words

| Word | Means |
|---|---|
| **Site** | A name and an address, with tags. Groups watches that belong together |
| **Watch** | One question about a site, with its own interval, limits and recipients. A site can have several: "is it up" every minute and "did the price list change" every six hours |
| **Check** | One run of a watch, with its result and duration |
| **Incident** | From the confirmed failure to the confirmed recovery. What falls again within 30 minutes, while others of it are still down, belongs to the same one |
| **Snapshot** | What a page said at one time, after cleaning. Stored only when it differs from the one before |
| **Change** | The difference between two snapshots |
| **Host** | A server of the owner. Sites, services, certificates and backups can belong to it |
| **Agent** | A small program on a host that tells how it is. It only tells; it takes no orders (section 7) |
| **Agreed state** | What the owner has confirmed: these ports, these rules, these keys. Everything else is a change |
| **Event** | Something that happened, with a time: a login, a restart, a deployment, an incident |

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
| `MAIL` | Can others trust the mail of a domain: SPF, DKIM, DMARC, blocklists? | 14 |
| `HOST` | Is the server healthy? Its agent reports | 12 |
| `HOST`, an agreed state | Is open what should be open, and nothing else? Are accounts, keys and important files as agreed? | 13, 14 |

## 3. Where it runs

**Never on the machine that it watches.** It needs a small server elsewhere: one container or a few systemd units.

```
 owner ──HTTPS──> watcher-web      Next.js: panel and API
                  watcher-worker   scheduler, decisions, alerts
                  watcher-fetcher  the only process that opens strangers' addresses
                  PostgreSQL       everything, also the schedule
                  a second place   confirms failures, and watches the watcher (phases 4 and 9)
 own servers ──HTTPS──> agents report every minute; nothing connects to them (phase 12)
```

The panel, the worker and the fetcher are one code base. The fetcher runs as a user of its own, without the database
password and without a way into private networks (section 8).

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
  result is "not measured" and no alert is sent. Then a second place is asked, if there is one: a site that works from there is "down from one place", without an incident.
- **Slow** is its own state with a limit per watch, judged over several checks and not by one.
- **Uptime** is time in state, not the share of good checks: `up / (up + down)`. Time not measured and planned
  maintenance are left out, and shown.
- **Who is told:** channels in an order, each with its tags, quiet hours and reminders. One that fails three times hands over to the
  next one. If only one is left that is not meant for these sites, it says of something serious that there is a message in the panel, and not which. All of them but e-mail go through the fetcher.
- **One cause, one message.** Watches can depend on another one (all sites of a server on that server). If five fail
  together, one message names five.
- **During a deployment** nobody is told. kui-deployer says what it is deploying; if the site stays down, the message names the deployment.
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
snapshot is only the starting point and sends nothing. For pages that only exist after JavaScript ran, there is a browser (phase 7): a fourth process, optional, with a user of its own. It keeps the same rules through a proxy beside it.

**Manners:** a `User-Agent` that says what it is; `Retry-After` obeyed; longer pauses after 403, 429 and 5xx; `robots.txt`
respected by default, and shown when it says no. Nothing pretends to be a person and nothing gets around a block.

## 7. Servers

The agent is **one file for the Python that every Debian and Ubuntu already has**, without other packages, so that it fits on a
mail server as well as on a small virtual machine. Goal: less than 30 MB of memory and 0.5% of one CPU.

- It **reports and takes no orders.** It opens a connection to the watcher; no port is opened for it. The answer of the
  watcher can only say "received", so somebody who takes over the watcher does not get the servers with it.
- It runs as a user of its own. What only root may read (firewall rules, health of the disks) is written to a file by a
  separate small unit that has no network.
- Each host has its own token. It can write for this one host and read nothing.
- Without a connection it keeps up to a day of reports and sends them later, so that an outage can be explained
  afterwards. Silence of the agent is judged together with the sites of the host: "the server is away" is one incident.
- What leaves the server is a fixed list of facts. Never contents of files, environment variables, or arguments of
  programs, because these hold passwords; rules and keys only as their fingerprint and what they allow.

**Not a list of graphs.** A graph answers a question; the alarm must come by itself. So limits have sensible defaults and are
about what will happen: "the disk is full in 3 days" and not "81%"; "memory was short for 10 minutes" and not a peak.

**How it is judged.** Each thing that a server tells about is a watch of its own (kind `HOST`): its disks, its memory, one
database, one tunnel. So incidents, channels, dependencies, maintenance and history are the same as for a site. A report makes
all of them due at once, and they are judged from the database; nothing is fetched. There are two levels: "needs attention" is
one message, an alarm is an incident. A stopped service must be seen in two reports; the agent sends the second one after 20
seconds when something changed. What is known about each kind of service stands in one table, `host.topics.ts`: its few values,
their units and limits.

**Agreed state** is the same idea as section 6: a snapshot, a difference, a message. A state is a list of lines, each with a name and a
value: a port and its program, a rule, a peer. Lines are compared by name, so their order never counts. The first list is what later ones
are compared with, and the owner is asked to look through it. Later a difference is either "that was me", which makes it the new agreed
state, or an incident. Which states there are stands in the table `STATES` of `host.topics.ts`. Two of them do not come from the agent:
the ports that open from outside are tried by the fetcher, and the rules of a provider are read through its API.

## 8. Security rules

- **Addresses are input of strangers.** The fetcher resolves the name itself, refuses private, loopback, link-local and
  VPN addresses (IPv4, IPv6 and mapped ones), connects to exactly the address it checked, and does it again for every
  redirect. The firewall refuses the same for its user, in case the code is wrong.
- A target inside the owner's network must be named in a settings file on the server, not in the panel.
- Limits for each fetch: 20 seconds, 5 MB after unpacking, 5 redirects.
- **Foreign pages are never shown as HTML** in the panel or in a mail; only as text.
- Patterns of the owner run with a time limit, so one bad expression cannot stop the worker.
- Headers and passwords of a watch are encrypted, never logged, and never sent to another host after a redirect.
- A heartbeat address is a secret: its hash finds the job, the address itself is encrypted, and it answers the same for a wrong one.
- The panel knows every server, port and weakness of the owner, so it is itself a target: no public page of its own except a
  status page, addresses and findings never in a mail in full, and an audit log of who looked at what under Security.
- Ports are only scanned on hosts that the owner entered and that have proven by their agent that they belong to them.
- Sign-in through the owner's single sign-on. Every page and every route needs it, except health, heartbeats and a
  published status page with its badges. A program shows a key instead: it reaches only a listed part of the API, and one that only reads changes nothing.

## 9. Data

| Table | Holds | Kept |
|---|---|---|
| `site`, `watch` | What is wanted, and the current state | Until deleted |
| `check` | Every result: time, state, duration of each step, reason | 14 days, one partition per day |
| `check_hour`, `check_day` | Median and 95th percentile of the response times | 90 days; always |
| `watch_span` | From when to when a watch was up, down or not measured | Always |
| `incident` | Start, end, cause, messages sent | Always |
| `snapshot` | Cleaned text, compressed, by hash | The last 50 per watch, and those with a change that was kept |
| `change` | From, to, amount, read or not | Always |
| `host`, `host_report`, `host_summary` | Servers with the hash of their token and the newest report; the values of each minute; the least, usual and most of each hour and day | Until deleted; 14 days; 90 days and always |
| `host_state` | The newest list of lines of each state, and how far the look from outside is | Until deleted |
| `agreed_state` | What was confirmed, by whom and when, with all earlier versions | Always |
| `cloud_account` | A connected provider, its token encrypted | Until deleted |
| `event` | Logins, use of root rights, restarts of servers | 1 year |
| `deployment` | Deployments that a kui-deployer told of, for the time line | 1 year |
| `contract` | What costs money or ends, entered by hand | Until deleted |
| `api_key`, `deployer` | Keys for programs as their hash; a connected kui-deployer with its last answer | Until deleted |
| `channel`, `delivery` | Ways to tell somebody, and whether it arrived | Deliveries 90 days |

100 watches every minute are 144,000 small rows a day, about 2 million in 14 days. A host adds one row a minute with all its
values in it, 1,440 a day.

## 10. Decisions

| # | Decision | Why |
|---|---|---|
| D1 | A program of its own, not a page of kui-deployer | The deployer goes down together with what it runs |
| D2 | Not a module of next-boilerplate, although its `observability` can do much of this | That needs the whole platform with tenants, roles and Redis. Its tried parts (checks, assertions, state machine, certificate and domain lookups) are the model and are taken over where they fit |
| D3 | PostgreSQL only | See section 3 |
| D4 | Uptime and changes in one program | The same schedule, fetcher, alerts and panel; only the decision differs |
| D5 | Text comparison before screenshots | It says what changed, is cheap and is not disturbed by fonts and advertisements |
| D6 | No artificial intelligence in the first version | Rules are predictable and free. A short summary of long changes can be added later |
| D7 | An agent that reports, not a watcher that signs in to the servers | One place with keys to all servers would be the best target in the house |
| D8 | Facts and counts, not whole logs | Logs hold personal data and passwords and need much space. The number of errors and the last few lines, cleaned, are enough to know where to look |
| D9 | Not Prometheus and Grafana | They are made for many servers and people who write queries. This shows the same kind of curves, but ready-made and few. If more is ever needed, the agent can offer its values in their format |

## 11. Open questions

| # | Question | Needed before | Proposal |
|---|---|---|---|
| Q1 | Where it runs | Phase 4 | A small server outside the network that is watched |
| Q2 | Name of the panel | Phase 4 | Decided, 31 December 2026: `watcher.` in front of the owner's domain; mails come from `watcher@` it |
| Q3 | The way to tell that does not need the own mail server | Phase 3 | Decided, 31 December 2026: Telegram, Slack, WhatsApp, and calls through Twilio or Netgsm |
| Q4 | Licence | Phase 1 | Decided, 31 December 2026: Apache 2.0, like kui-react |
| Q5 | Which pages of others come first | Phase 0 | Five to ten real ones, to measure the noise with |
| Q6 | Which servers get an agent, and which cloud firewalls are read through the provider's API | Phases 12 and 13 | All own servers; a token of the provider that may only read |
