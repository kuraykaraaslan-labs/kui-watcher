# Phase 6: Feeds, values and versions

**Goal:** exact answers where a page would only be guessed at.

**Tasks**
- [ ] `FEED` (RSS, Atom, JSON Feed): new entries, filtered by words; an entry that moves or is edited is not new.
- [ ] `SITEMAP`: new and removed pages, filtered by path; large and nested ones.
- [ ] `VALUE`: a JSON path or a part of a page as text, number or price, also written as `1.299,90 TL`; limits, and change in percent; a chart of the course.
- [ ] `FILE`: a new version by checksum, size or date, for example a PDF price list; its text is compared if it has any.
- [ ] `RELEASE`: GitHub releases and tags, npm versions; only major, or also minor and patch.

**Done when**
- [ ] Each kind reported a real change of a real site.
- [ ] "Below 500" sends one message when it is crossed, not one per check.
