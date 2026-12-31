# Phase 7: Pages that need a browser

**Goal:** pages that are built by JavaScript can be followed.

**Tasks**
- [x] A watch can switch to a headless browser; it is suggested when the plain page has almost no text.
- [x] One page at a time, a fresh profile each, with its own user, sandbox, memory limit and time limit. The network rules of the fetcher hold for every request of the page.
- [x] Wait for a part to appear; click away a cookie notice named by the owner; block images, fonts and video.
- [x] A screenshot with every change; optional comparison of a region of the picture, with a tolerance.
- [x] The shortest interval is 15 minutes.
- [x] Each watched site and page shows a picture of how it looks now (wish of 31 December 2026).

**Done when**
- [ ] A page without any text in its HTML is followed correctly for a week.
- [x] A page that uses all memory ends its own browser and nothing else.
- [x] A script in a page cannot reach a private address.

**Notes**
- The browser is a process of its own (`browser/index.ts`) and optional: `kui-watcher-browser on` on the server. Without it a page that
  seems to need one says so.
- All of its traffic goes through a proxy that lives as long as the page. The proxy resolves the names, checks each address like the
  fetcher and connects to exactly the checked one. WebRTC and QUIC, which would go around it, are off.
- Tried with a real browser: requests, frames, redirects, windows, beacons, WebSockets and WebRTC to `127.0.0.1` in six spellings.
- Memory is counted over all processes of the browser five times a second. A page gets 700 MB and 60 seconds.
- A part that is compared as a picture is reduced to 48 x 48 average colours. It takes part in the comparison as a line of text, so
  confirmation, rules and messages are the same as for text.
- Text in frames and in shadow DOM is not read; such a part can be compared as a picture.
- **The picture of now** (`modules/picture`): what a visitor sees first, 1280 x 800, kept as WebP of 960 x 600 in `watch_picture`, only the newest one.
  It is taken without the headers of the watch and without signing in, so a page behind a login shows its login. Only of a page that is up; the
  one before stays while it is down. Again after a change that was found on the same site, a deployment, when the site is back, and at least once a day.
  A try that fails is repeated after an hour.
- The browser makes the picture small itself, so nothing outside of its sandbox decodes what a stranger drew. The worker only looks at the first
  bytes: a WebP of exactly this size, at most 600 KB. It takes one at a time, behind the checks that wait for the browser.
- The unit with its user, its sandbox and the firewall was tried in a test machine: a page that only its script fills was read, and private addresses were refused by the
  program and by the firewall alone. The first try found that the unit ended the browser for a harmless question about memory keys; corrected. That machine
  only imitates a processor, so nothing can be said about the time there.
- **Not done yet:** a week with a real page.
