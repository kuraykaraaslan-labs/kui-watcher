# Phase 0: Proof

**Goal:** measure what the design only assumes, with throwaway scripts.

**Tasks**
- [ ] Fetch five to ten real pages of others every 15 minutes for two days. Count the false changes with raw HTML, with readable text, and with the learned noise removed.
- [ ] Note how many need JavaScript, how many have a feed, and how many refuse an honest `User-Agent`.
- [x] Show that the fetcher cannot reach private addresses: a name that changes its address between check and connection, a redirect inside, IPv6 and mapped addresses.
- [x] 200 watches at 30 to 60 seconds: memory, CPU and how late checks start on a server with 2 CPUs.
- [x] Memory and time of a headless browser for one page.

**Done when**
- [ ] On the chosen pages, cleaning leaves fewer than one false change per page and week, or the design is changed.
- [x] Checks start less than 2 seconds late at that load.

**Results**
- **200 watches** (100 every 30 seconds, 100 every 60; seven sites that take 3 to 5 seconds and three that never answer), all of it held on two CPUs:
  4.9 checks a second. The worker takes 3 % of one CPU and 205 MB, the fetcher 1.5 % and 145 MB, the web process 111 MB and PostgreSQL 45 MB, both of them
  almost no CPU. Checks started 0.26 seconds late on average, 99 of 100 within 0.51 seconds, the latest after 0.87 (1421 checks in five minutes).
  The clock of the test computer jumps forward by 3.6 seconds every half a minute; checks that such a jump fell into look later than they were and are not counted.
- **Private addresses:** `modules/fetcher/fetcher.fetch.test.ts` tries eleven spellings of an address inside, names that lead there (IPv4, IPv6 and
  mapped), a redirect inside, and a name that changes its address: it is asked once for each connection, and the address that was checked is the
  one that is used. The server inside was never reached. `modules/fetcher/fetcher.guard.test.ts` holds the list of ranges, and
  `modules/browser/browser.test.ts` shows the same for a page in the browser.
- **Browser, one page** (the sign-in page of the panel, eight times each): 1.7 to 2.6 seconds with the start of the browser, at most 213 MB over all
  of its processes. A page of others with much on it takes more; it is ended at 700 MB or after 60 seconds.
