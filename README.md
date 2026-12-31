<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="brand/wordmark-inverse.svg">
    <img src="brand/wordmark.svg" alt="kui-watcher: Is it up, and what is new?" width="327">
  </picture>
</p>

<p align="center">Watches your sites from outside and tells you when something fails. Small, self-hosted, for one person.</p>

# kui-watcher

It answers three questions, each at an interval of its own, from every 30 seconds to once a month:

1. **Is it up?** Your sites and services: down, slow, or with the wrong answer.
2. **Is there something new?** Any page on the internet: a changed text, a new entry, a price below a limit.
3. **Are the servers well, and as you left them?** Disks, services, updates, backups; firewall, open ports, logins.

**Status: young.** The first two questions are answered, and the third one with an agent on each server. It is tested with real processes and the installer in a test machine, but it has not yet run for weeks anywhere. See the [phases](docs/phases/README.md).

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/incident-dark.png">
    <img src="docs/assets/incident.png" alt="An incident: three sites of one server are down, and just before that the server was started again" width="800">
  </picture>
</p>

## Why it exists

A monitor that sits on the machine it watches goes down together with it. One that writes for every hiccup is soon ignored. So:

- **It runs somewhere else,** and a small watchman on a third machine tells you when kui-watcher itself is away.
- **"Down" is only said when it is certain.** A failure is looked at again after 10 and 20 seconds, and before anything is said
  it checks whether its own network is there.
- **One cause, one message.** Ten sites of one server fail together: you get one message that names ten, and one when they are back.
- **A message arrives.** If a channel fails three times, the next one takes over and says so.

## Features

| | |
|---|---|
| **Checks** | Status, text that must or must not be there, duration, own headers (stored encrypted), redirects; an interval, or times like "weekdays at 9" with a time zone |
| | Try a watch before you save it: fetch a sample, take status and text from it, keep it to compare with later |
| | For every failure the reason, the step it happened in, and the beginning of the answer |
| **More than sites** | Certificates, registrations of domains, DNS records, ports, and jobs that have to call in ("did the backup run?") |
| **What is new** | Pages compared word by word, feeds, sitemaps, prices and other values, files, releases on GitHub and npm; a browser for pages that need one, and a picture of how each page looks now |
| **Servers** | A small agent without orders tells about disks, memory, services, PostgreSQL, Redis, WireGuard, OpenVPN, containers, updates and backups. "Full in 3 days" and not "81%" |
| | Tells when a firewall rule, an open port, a login, an account, a key or an important file is not as you agreed |
| **Incidents** | Grouped by cause; dependencies between watches; planned maintenance, once or repeated; "I know"; notes |
| | "What to do when it is down" goes out with the message; the page of the incident shows what happened in the ten minutes before it |
| **Control room** | A map of what runs where, one time line of everything, search, contracts with a reminder, a screen for the wall, and a mail in the morning only if there is something new |
| **Messages** | E-mail, Telegram, Slack, WhatsApp, signed webhooks, and a telephone call through Twilio or Netgsm |
| | By tag or per watch, with quiet hours in which only "down" is told, reminders, and a test button for each channel |
| **History** | Uptime over months, reports, a status page and badges to share; a second place that confirms a failure |
| **Connections** | Keys for programs, export and import, and kui-deployer: quiet while a site is being deployed |
| **Panel** | Light and dark, on the phone too; sign-in by OpenID Connect, with roles; audit log |

## How it works

```
panel ────> PostgreSQL <──── worker ──socket──> fetcher ──> the internet
(Next.js)   also the schedule  decides, tells    no secrets, no way into private networks
```

- **PostgreSQL is the only service.** It holds the schedule as well: the worker takes what is due under a lease, so a crash loses nothing
  and nothing runs twice.
- **The fetcher is a process of its own** and the only one that opens addresses. It resolves each name itself, refuses everything
  that is not public, connects to exactly the address it checked, and does that again for every redirect. On a server it also has a
  Linux user and firewall rules of its own.
- **What strangers send is only ever shown as text.**

The details and the reasons are in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

**Stack:** Next.js 16 (App Router) and React 19 for the panel, TypeORM on PostgreSQL for the data, zod for everything that comes in, Tailwind
CSS 4 and [kui-react](https://github.com/kuraykaraaslan/kui-react) for the screens, all in strict TypeScript.

## Run it locally

Needs Linux, Node.js 24 and PostgreSQL.

```bash
npm ci
cp .env.example .env        # and fill it in, see below
npm run migration:run
npm run dev                 # the panel, http://localhost:3500
npm run dev:fetcher         # each in a terminal of its own; the fetcher first
npm run dev:worker
```

### Settings

| Variable | Meaning |
|---|---|
| `DATABASE_URL` | The PostgreSQL database |
| `ACCESS_TOKEN_SECRET` | Signs the sessions |
| `SETTINGS_ENCRYPTION_KEY` | Encrypts headers, tokens and passwords. **Without it they cannot be read again**, so keep a copy elsewhere |
| `PANEL_URL` | The panel's own address, for sign-in and for links in messages |
| `SSO_ISSUER`, `SSO_CLIENT_ID`, `SSO_CLIENT_SECRET`, `SSO_REDIRECT_URI` | The only way to sign in: an account of another site, by OpenID Connect |
| `SMTP_URL`, `MAIL_FROM` | For messages by e-mail |
| `TIME_ZONE` | The clock in messages |
| `FETCHER_SOCKET` | Where the worker reaches the fetcher |
| `NETWORK_REFERENCES` | Two unrelated sites that are always there, to tell a fault of the own network |
| `FETCHER_ALLOWED_TARGETS` | Only in the environment of the fetcher: addresses inside your own network that it may open |

### Commands

| Command | What it does |
|---|---|
| `npm test`, `npm run typecheck`, `npm run lint` | Checks without any service |
| `TEST_DATABASE_URL=postgresql://.../watcher_test npm run test:integration` | Tests with real processes, servers and PostgreSQL. **They empty this database** |
| `npm run build`, `npm start`, `npm run start:worker`, `npm run start:fetcher` | Production build, and the three processes |
| `npm run migration:generate -- migrations/Name` | Writes a migration from the entities; never edit one that has run |
| `npm run migration:run`, `npm run migration:revert` | Applies the new migrations; takes back the last one |
| `npm run brand:build` | Writes the logo files again after a change in `brand/geometry.mjs` |

## Installing it on a server

One script for Debian and Ubuntu installs and updates it, with a way back, nightly backups and limits, so that it can stand next to other
things: [docs/INSTALL.md](docs/INSTALL.md).

## Small on purpose

| Limit | Reason |
|---|---|
| **One owner.** No teams or tenants | Only its owner uses it |
| **A few hundred watches,** one worker | That is a small table with an index. No queue and no Redis that could fail as well |
| **It only watches.** It runs no commands and changes no firewall | Otherwise whoever takes it over has your servers too |
| **No way around a login or a captcha** of other people's sites | A page that says no is reported as one that says no |
| **Ready-made pages** instead of dashboards to build | A graph answers a question; the alarm has to come by itself |

**Take something else** (Uptime Kuma, Prometheus with Grafana, a hosted service) if you need several users, checks from many countries or
queries of your own.

## Repository

| Folder | Holds |
|---|---|
| `app/` | Pages and API routes, kept thin |
| `modules/` | One folder per subject (`watch`, `incident`, `channel`, `fetcher`, ...) with its service, entities and screens |
| `worker/`, `fetcher/`, `browser/` | The processes beside the panel; the browser is optional |
| `agent/` | The program for your servers: one Python file and its installer |
| `server/` | Installation, update, backup, firewall, and the watchman for a third machine |
| `libs/` | Database, settings, encryption, rate limit |
| `migrations/`, `tests/` | Database changes; tests that need services |
| `brand/` | The logo and its [rules](brand/README.md) |
| `vendor/` | kui-react and kui-player as packed files, because they are not on npm |

## Documentation

- [Architecture](docs/ARCHITECTURE.md): how it decides, data, security, decisions and their reasons
- [Installation](docs/INSTALL.md): server, updates, backups, the watchman
- [Phases](docs/phases/README.md): what is built in which order, and when a phase counts as done
- [Brand](brand/README.md): logo, colours and how to use them

## Support and license

Kuray Karaaslan builds and maintains it for their own sites. Faults and ideas go into this repository's issues; please report a
security problem privately, through *Security → Report a vulnerability*.

Apache-2.0, see [LICENSE](LICENSE) and [NOTICE](NOTICE).
