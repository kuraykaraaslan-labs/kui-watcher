# Phase 1: Foundation

**Goal:** an empty but complete application that follows the conventions of kui-deployer.

**Tasks**
- [ ] Next.js, strict TypeScript, Tailwind, ESLint, Vitest, kui-react and its tokens.
- [ ] Validated environment, errors, logger, encryption, rate limiter, TypeORM and the first migration.
- [ ] Single sign-on, sessions with hashed tokens, audit log. No open registration.
- [ ] `watcher-worker` and `watcher-fetcher` as processes of their own; `/api/health` tells whether the worker is alive.
- [ ] Shell with Overview, Sites, Changes, Incidents and Settings; light, dark and phone.
- [ ] CI for lint, types, tests and build; a check that no secret is committed, because the repository is public.

**Done when**
- [ ] Every page and route except sign-in and health refuses an anonymous visitor.
- [ ] A stopped worker is visible in the panel within a minute.
