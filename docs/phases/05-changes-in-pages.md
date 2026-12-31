# Phase 5: Changes in pages

**Goal:** you see what changed on a page of others, and hear nothing about what does not matter.

**Tasks**
- [x] `PAGE` watch: whole readable text, or one or more parts by selector; parts to leave out.
- [x] Set-up in three steps: address, preview of the extracted text with a choice of parts, rhythm and rules. A feed is offered if there is one.
- [x] Learned noise from three fetches; ignore patterns; "ignore this from now on" beside every change.
- [x] Conditional requests, confirmation by a second fetch, manners from section 6.
- [x] States `BLOCKED` and `BROKEN` with a message, once.
- [x] Snapshots by hash, comparison by words, old and new side by side.
- [x] Rules: any, only added, contains, no longer contains, at least so many words.
- [x] Changes as an inbox: unread, kept, per site. Messages now, or collected daily or weekly.

**Done when**
- [ ] The pages of phase 0 run for a week: every real change is found, with fewer than one false one per page.
- [x] A captcha, an error page and a changed layout are reported as such, never as a change and never as silence.
- [x] A page with hostile content (scripts, huge size, broken encoding) does no harm in the panel or in a mail.

**Notes**
- A different text is fetched again after a minute. Only the same text twice is a change. If a page is different at every look, three
  looks are taken and only the lines that stay are compared, so a real change is still found.
- Old texts are stored as they were read and cleaned when they are compared, so a new pattern also works on old changes.
- A page is not "down": it is "Blocked" or "Not readable", without an incident. It is tried again after 5 and 30 minutes, then
  told once, and once more when it can be read again.
- `Retry-After` is obeyed up to a day. Without it, 403 and 429 mean a pause of an hour and 5xx one of five minutes.
- If `robots.txt` itself cannot be read because the server is broken, the page is tried: its own failure is told.
- The 50 newest texts of a page stay, and those of changes that the owner keeps. Changes go after a year, unless kept.
- Collected messages come at nine on the clock of `TIME_ZONE`.
- A feed that a page names is offered while the page is set up; one click watches the feed instead (phase 6).
- **Not done yet: the week with real pages,** which needs the list of phase 0.
