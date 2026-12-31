# Phase 4: Installation

**Goal:** it runs outside the watched network, and somebody watches the watcher.

**Tasks**
- [ ] One script that installs and updates it, with a way back. Units with memory limits, so that it can never harm what else runs there.
- [ ] A Linux user and firewall rules of its own for the fetcher.
- [ ] Panel over HTTPS under its own name (Q2), entered at the single sign-on.
- [ ] Nightly backup, and a tried way to restore it.
- [ ] A watchman for the watcher: a small script on a third machine asks `/api/health` and writes by itself. The `watch.sh` of kui-deployer already does exactly this.
- [ ] The own sites as first watches.

**Done when**
- [ ] After a restart of the server everything returns by itself.
- [ ] The watcher is stopped: a message from the third machine arrives.
- [ ] It ran for a week without a false alert.

**Notes**
- The installer, its instructions and the test of the backup are written but not in the repository yet: they are being tried in a
  test machine first. A script that runs as root on a server is published only after it has worked once from beginning to end.
