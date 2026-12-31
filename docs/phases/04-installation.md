# Phase 4: Installation

**Goal:** it runs outside the watched network, and somebody watches the watcher.

**Tasks**
- [x] One script that installs and updates it, with a way back. Units with memory limits, so that it can never harm what else runs there.
- [x] A Linux user and firewall rules of its own for the fetcher.
- [x] Panel over HTTPS under its own name (Q2), entered at the single sign-on.
- [x] Nightly backup, and a tried way to restore it.
- [ ] A watchman for the watcher: a small script on a third machine asks `/api/health` and writes by itself. The `watch.sh` of kui-deployer already does exactly this.
- [x] The own sites as first watches.

**Done when**
- [x] After a restart of the server everything returns by itself.
- [ ] The watcher is stopped: a message from the third machine arrives.
- [ ] It ran for a week without a false alert.

**Notes**
- Tried in a test machine from beginning to end: a fresh installation, installing again (changes nothing), backup and restore, the rules of the
  fetcher, a restart of the machine, an update, the way back and forward again. An update whose change of the database fails leaves the old version
  running and the database as it was; a way back that fails starts the present version again.
- Installed on a real server on 31 December 2026 from a version built elsewhere, beside another site, with the own sites as first watches. It uses about
  330 MB there. The first round found nothing: the unit of the fetcher forbade the question which addresses are the machine's own, and the test machine had
  only targets that were named as allowed. Corrected, and now such a unit does not start. Open: the first sign-in by the owner, a way to be told, the watchman and the week.
- A server with less than 4 GB gets a version that was built elsewhere: `server/pack.sh`.
