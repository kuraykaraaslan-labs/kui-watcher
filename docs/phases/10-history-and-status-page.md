# Phase 10: History and status page

**Goal:** uptime over months, and a page to share.

**Tasks**
- [x] Hourly and daily summaries; raw checks go after 14 days.
- [x] Uptime of 24 hours, 7, 30, 90 and 365 days; response time with median and 95th percentile; time not measured is visible.
- [x] A monthly summary by mail: uptime, incidents, slowest sites, changes.
- [x] A public status page: chosen sites under chosen names, incidents and maintenance. Addresses and causes only if released.
- [x] Export as CSV.

**Done when**
- [x] The uptime shown equals one counted by hand from the incidents of a test month.
- [x] The status page gives away nothing that was not chosen, also not in its data.

**Notes**
- Uptime is not made from the checks but from the times in state (`watch_span`): a few rows a year for each watch, kept for ever, so every window is
  exact. "Down" begins at the first failure, like the incident.
- Hours and days hold the response times only. Up to 7 days the median is exact; for more it is the middle of the days.
- Percentages are rounded down: 100% means never away.
- The month is told on its first day at nine, to mail channels that want it.
- The status page is made on the server, and what a stranger can get is one type (`PublicPage`). Not shown at all: details of a failure, your
  notes, names of a maintenance, and watches that were not chosen. A page that is not published answers like one that does not exist.
- A watch that is paused or not measured is "Not measured" there, never "works".
- Days are days in UTC.
