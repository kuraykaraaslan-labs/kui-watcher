# Phase 3: Incidents and alerts

**Goal:** one message when it fails, one when it is back, and none in between.

**Tasks**
- [ ] Incidents with start, end, cause, course and notes.
- [ ] Channels: e-mail, webhook, and one that does not need the own mail server (Q3). Each with a test button.
- [ ] Who gets what: per watch or tag; quiet hours for everything except "down"; a reminder after a chosen time; "I know" stops reminders.
- [ ] One message for failures with one cause; dependencies between watches.
- [ ] Planned maintenance, once or repeated.
- [ ] A message that could not be sent is tried again, then sent through the next channel, and the failure is shown.
- [ ] The own network is checked before anything is called down.

**Done when**
- [ ] A site is stopped for real: the message arrives within 90 seconds at an interval of one minute, and one more at the end.
- [ ] Ten sites of one server fail together: one message.
- [ ] The mail server is stopped: the message arrives another way.
- [ ] The watcher's own network is cut for five minutes: no false alert, and a gap in the history.
