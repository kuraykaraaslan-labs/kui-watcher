# Phase 4: Installation

**Goal:** it runs outside the watched network, and somebody watches the watcher.

**Tasks**
- [ ] One script that installs and updates it, with a way back. Units with memory limits, so that it can never harm what else runs there.
- [x] A Linux user and firewall rules of its own for the fetcher.
- [ ] Panel over HTTPS under its own name (Q2), entered at the single sign-on.
- [x] Nightly backup, and a tried way to restore it.
- [ ] A watchman for the watcher: a small script on a third machine asks `/api/health` and writes by itself. The `watch.sh` of kui-deployer already does exactly this.
- [ ] The own sites as first watches.

**Done when**
- [ ] After a restart of the server everything returns by itself.
- [ ] The watcher is stopped: a message from the third machine arrives.
- [ ] It ran for a week without a false alert.

**Notes**
- Tried in a test machine from beginning to end: a fresh installation, installing again (changes nothing), backup and restore, and
  the rules of the fetcher. Still open there: an update, the way back, and a restart of the machine.
- A server with less than 4 GB gets a version that was built elsewhere: `server/pack.sh`.
