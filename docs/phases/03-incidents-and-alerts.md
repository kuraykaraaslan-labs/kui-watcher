# Phase 3: Incidents and alerts

**Goal:** one message when it fails, one when it is back, and none in between.

**Tasks**
- [x] Incidents with start, end, cause, course and notes.
- [x] Channels: e-mail, webhook, Telegram, Slack, WhatsApp, and a telephone call through Twilio or Netgsm. Each with a test button.
- [x] Who gets what: per watch or tag; quiet hours for everything except "down"; a reminder after a chosen time; "I know" stops reminders.
- [x] One message for failures with one cause; dependencies between watches.
- [x] Planned maintenance, once or repeated.
- [x] A message that could not be sent is tried again, then sent through the next channel, and the failure is shown.
- [x] The own network is checked before anything is called down.
- [x] A channel is slowed down when there are many messages, so that a site that goes up and down all day does not flood anybody.

**Done when**
- [x] A site is stopped for real: the message arrives within 90 seconds at an interval of one minute, and one more at the end.
- [x] Ten sites of one server fail together: one message.
- [x] The mail server is stopped: the message arrives another way.
- [x] The watcher's own network is cut for five minutes: no false alert, and a gap in the history.

**Notes**
- A message waits 4 seconds for others that fail together, 12 while any watch is still being looked at, and 30 if that one is on the
  same server: a server that hangs is found out one timeout after the other.
- Neighbours on the same server address are asked as soon as one of them fails.
- A telephone rings for "down" and for reminders only, and says a sentence that the owner wrote. An accepted call counts as sent;
  whether somebody picked up is not known, so the reminder calls again.
- WhatsApp takes only approved templates from a business that was not written to during the last day. The template needs one
  `{{1}}`, for example: `Message from kui-watcher: {{1}} Open the panel for more.`
- The five services were asked with made-up credentials, and their refusals are understood. **Not tried yet: a real message through
  each of them,** because that needs the owner's accounts. The test button does it. The format for Netgsm comes from its own
  published package, since its public documentation did not show it.
- "The mail server is stopped" and "ten sites" are tests that run with real processes. The five minutes without a network and the
  90 seconds were run once in real time, with references and sites that hang or refuse.
- **Slowdown:** the first four messages within six hours go at once. Then the pauses grow: 5, 10, 20, 40, 60 minutes, and what
  comes meanwhile is one message. A site that was not told as down within these hours waits two minutes at most. No telephone rings for
  something that is well again. It can be switched off for each channel.
