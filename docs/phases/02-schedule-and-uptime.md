# Phase 2: Schedule and uptime

**Goal:** sites are checked, each at its own interval.

**Tasks**
- [ ] Sites and watches: add, change, pause, delete, tags; several addresses pasted at once.
- [ ] Schedule: interval from 30 seconds to 30 days, or cron with time zone; `nextCheckAt`, lease, fixed shift, no drift, no catching up.
- [ ] The guarded fetcher: checked and pinned address, redirects, time and size limits.
- [ ] `HTTP` watch: method, headers, expected status, text that must or must not be there, limit for "slow".
- [ ] Duration by step: name, connection, TLS, first byte, all.
- [ ] States with quick repetition, "not measured", and the reason of a failure.
- [ ] Panel: list with state, last checks and response time; details of one watch; "Check now"; a trial run before saving.

**Done when**
- [ ] Watches with 30 seconds, 5 minutes and "weekdays at 9" run side by side for a day, each on time.
- [ ] The worker is killed in the middle of checks: none is lost for good, none runs twice at once.
- [ ] A site that hangs for 20 seconds does not delay the others.
- [ ] All tries to reach a private address are refused.
