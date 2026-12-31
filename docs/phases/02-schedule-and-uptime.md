# Phase 2: Schedule and uptime

**Goal:** sites are checked, each at its own interval.

**Tasks**
- [x] Sites and watches: add, change, pause, delete, names, tags; several addresses pasted at once.
- [x] Schedule: interval from 30 seconds to 30 days, or cron with time zone; `nextCheckAt`, lease, fixed shift, no drift, no catching up.
- [x] The guarded fetcher: checked and pinned address, redirects, time and size limits.
- [x] `HTTP` watch: method, headers, expected status, text that must or must not be there, limit for "slow".
- [x] Duration by step: name, connection, TLS, first byte, all.
- [x] States with quick repetition, "not measured", and the reason of a failure.
- [x] Panel: list with state, last checks and response time; details of one watch; "Check now"; a trial run before saving, whose answer can fill in what is expected and is kept as a sample.

**Done when**
- [ ] Watches with 30 seconds, 5 minutes and "weekdays at 9" run side by side for a day, each on time.
- [x] The worker is killed in the middle of checks: none is lost for good, none runs twice at once.
- [x] A site that hangs for 20 seconds does not delay the others.
- [x] All tries to reach a private address are refused.

## Notes

- The state "not measured" does not replace the one before it: a watch that was down stays down until a check says otherwise, but the panel shows that nothing is known now.
- A pause ends the state. Afterwards a watch begins as new.
- Names are resolved with the name servers of the machine directly, not through its hosts file.
