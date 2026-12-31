# kui-watcher

Knows how your sites and servers are, from outside, and tells you:

1. **Is it up?** Your own sites, services and nightly jobs: down, slow, or a certificate about to end.
2. **Is there something new?** Any page on the internet: a changed text, a new entry, a new version, a price below a limit.
3. **Are the servers well, and as you left them?** Disks, services, updates, backups; firewall, open ports, logins.

Every watch has its own interval, from every 30 seconds to once a month.

**Status: it checks whether sites are up, and tells you by e-mail, Telegram, Slack, WhatsApp, a call or a webhook (phase 3).** The design is in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), the way there in
[docs/phases](docs/phases/README.md).

## Development

Needs Node 24 and PostgreSQL.

```bash
npm install
cp .env.example .env        # and fill it in
npm run migration:run
npm run dev                 # the panel, http://localhost:3500
npm run dev:fetcher         # each in a terminal of its own; the fetcher first
npm run dev:worker
```

| Command | |
|---|---|
| `npm test` | Unit tests |
| `TEST_DATABASE_URL=postgresql://.../watcher_test npm run test:integration` | Tests with real processes. They empty this database |
| `npm run typecheck`, `npm run lint`, `npm run build` | |

## License

Apache-2.0, see [LICENSE](LICENSE) and [NOTICE](NOTICE).
