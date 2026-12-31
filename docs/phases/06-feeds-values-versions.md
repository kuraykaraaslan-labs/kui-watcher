# Phase 6: Feeds, values and versions

**Goal:** exact answers where a page would only be guessed at.

**Tasks**
- [x] `FEED` (RSS, Atom, JSON Feed): new entries, filtered by words; an entry that moves or is edited is not new.
- [x] `SITEMAP`: new and removed pages, filtered by path; large and nested ones.
- [x] `VALUE`: a JSON path or a part of a page as text, number or price, also written as `1.299,90 TL`; limits, and change in percent; a chart of the course.
- [x] `FILE`: a new version by checksum, size or date, for example a PDF price list; its text is compared if it has any.
- [x] `RELEASE`: GitHub releases and tags, npm versions; only major, or also minor and patch.

**Done when**
- [ ] Each kind reported a real change of a real site.
- [x] "Below 500" sends one message when it is crossed, not one per check.

**Notes**
- The five kinds share the engine of the pages: the same fetcher, manners, pauses, states and inbox. No incident is opened for them.
- A feed entry is known by its id and its link, and by its title only if it has neither. The known ones stay known when they leave the feed for a while.
- A sitemap counts only when all its files could be read; half an answer would look like removed pages. Pages that are gone, a value
  and a file are looked at a second time before they are told.
- "In percent" counts from the value that was told last, so small steps add up.
- Numbers: with both signs the last one is the decimal sign; `1.299` alone is taken as a thousand. "How numbers are written" settles it.
- A file is compared by its checksum alone. The date of a server changes without a new file, and the size is only shown.
- The text of a PDF is read in the same guarded thread as a page, with 256 MB and 8 seconds.
- Versions come from the public addresses of GitHub and npm, without a token.
- **Not done yet:** a real change of a real site for each kind. That needs days of watching.
