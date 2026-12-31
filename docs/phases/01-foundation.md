# Phase 1: Foundation

**Goal:** an empty but complete application that follows the conventions of kui-deployer.

**Tasks**
- [x] Next.js, strict TypeScript, Tailwind, ESLint, Vitest, kui-react and its tokens.
- [x] Validated environment, errors, logger, encryption, rate limiter, TypeORM and the first migration.
- [x] Single sign-on, sessions with hashed tokens, audit log. No open registration.
- [x] `watcher-worker` and `watcher-fetcher` as processes of their own; `/api/health` tells whether the worker is alive.
- [x] Shell with Overview and Settings; light, dark and phone. Sites, Incidents and Changes get their place in the phase that builds them, so that the menu never leads to an empty page.
- [ ] CI for lint, types, tests and build; a check that no secret is committed, because the repository is public. Written as `docs/ci.yml`; it belongs into `.github/workflows`, which needs a GitHub login with the `workflow` permission.

**Done when**
- [x] Every page and route except sign-in and health refuses an anonymous visitor.
- [x] A stopped worker is visible in the panel within a minute.

**Checked on 31 December 2026** with 37 unit tests, 32 integration tests on a real PostgreSQL with real processes, and the
production build in a browser (desktop and phone, light and dark). A killed worker showed after 32 seconds. Sign-in was tested
against a stand-in for the other site; the real one follows with the installation, because it needs an entry there.

**Different from kui-deployer, whose foundation this is:** no Redis. Sign-ins in progress and signs of life are in PostgreSQL, the
rate limiter counts in memory. The fetcher refuses to start if it is given a secret.
