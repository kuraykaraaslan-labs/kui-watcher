# Phase 0: Proof

**Goal:** measure what the design only assumes, with throwaway scripts.

**Tasks**
- [ ] Fetch five to ten real pages of others every 15 minutes for two days. Count the false changes with raw HTML, with readable text, and with the learned noise removed.
- [ ] Note how many need JavaScript, how many have a feed, and how many refuse an honest `User-Agent`.
- [ ] Show that the fetcher cannot reach private addresses: a name that changes its address between check and connection, a redirect inside, IPv6 and mapped addresses.
- [ ] 200 watches at 30 to 60 seconds: memory, CPU and how late checks start on a server with 2 CPUs.
- [ ] Memory and time of a headless browser for one page.

**Done when**
- [ ] On the chosen pages, cleaning leaves fewer than one false change per page and week, or the design is changed.
- [ ] Checks start less than 2 seconds late at that load.
