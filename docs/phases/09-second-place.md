# Phase 9: A second place

**Goal:** "down" is said only when two places agree.

**Tasks**
- [x] A second role for the agent of phase 12, or a program of its own if this phase comes first: it fetches its tasks over HTTPS, keeps no data and needs no open port.
- [x] A failure is confirmed there before an incident opens. "Down from one place only" is a state of its own, without an alarm at night.
- [x] Response times by place.
- [x] If the second place is away, the first decides alone, and the panel says so.
- [x] The agent takes over the watch over the watcher from phase 4.

**Done when**
- [x] A site blocked for one place only opens no incident.
- [x] With the agent stopped, a real failure is still reported in time.

**Notes**
- It is a program of its own (`place/index.ts`, `npm run build:place` makes one file that needs only Node), because it uses the same code for
  checks as the watcher. The agent of phase 12 has another task and has to be smaller: this one takes about 80 MB.
- It asks `/api/places/work` for tasks; the panel keeps the question open for up to 20 seconds, so a task begins within half a second. It has
  the address rules of the fetcher, so nobody can use it to look into the network of its machine.
- It gives back what it saw, and the watcher judges it by the rules of the watch. It gets the headers that were entered for a site.
- Asked are sites, ports, certificates and records. It is asked from the first failure on. "It works from there" counts for 25 seconds; one place
  that sees the failure too is enough. If no answer comes within 35 seconds, or it has no network itself, the watcher decides alone.
- "Down from one place" sends one message that quiet hours hold back, no call and no incident.
- A place that is silent for 10 minutes is told, once.
- It writes a mail itself if the watcher does not answer, or not all of it works, for 3 minutes. It needs a mail server of its own for that; the
  panel shows whether it has one. Then the script of phase 4 is not needed on that machine.
- It is installed by `server/outside/place.sh`. Tried in a test machine: it answers for the panel, takes 40 MB and opens no port. Not yet on a real server.
