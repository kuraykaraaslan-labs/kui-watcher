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
- [x] Watches with 30 seconds, 5 minutes and "weekdays at 9" run side by side for a day, each on time.
  Seen in a run of 24 hours and 24 minutes, with a fourth watch beside them that hangs at every check: while the clock of the computer was steady, 2,303 checks began 0.25 s late on average and 0.51 s at most.
  Between 1 and 7 o'clock none of the 1,152 was missing. "Weekdays at 9" ran on Friday at 09:00:11, the 11 seconds being its fixed shift, and is next due on Monday.
  The computer itself slept several times, 2 hours and 25 minutes in all, and corrected its clock by 2 to 4 seconds again and again; every later check but those of one gap fits such a step.
  In that gap the worker stood still for two minutes while heavy tests ran beside it, in the middle of a check. What was due meanwhile was missing without a word; now it is written down as not measured.
  A server that does not sleep: 21 sites every minute for 14 hours, 18,128 checks, 0.26 s late on average and 0.77 s at most.
- [x] The worker is killed in the middle of checks: none is lost for good, none runs twice at once.
- [x] A site that hangs for 20 seconds does not delay the others.
- [x] All tries to reach a private address are refused.

## Notes

- The state "not measured" does not replace the one before it: a watch that was down stays down until a check says otherwise, but the panel shows that nothing is known now.
- A pause ends the state. Afterwards a watch begins as new.
- Names are resolved with the name servers of the machine directly, not through its hosts file.
