# Phase 14: Security events

**Goal:** you hear of a login or a change that was not yours.

**Tasks**
- [ ] SSH: every successful login with account, key and network; a message only when the account, the key or the network is new. Failed ones as counts.
- [ ] Use of root rights by an account that never did so before.
- [ ] Agreed state of: accounts and groups with special rights, authorized keys (as fingerprints), sudo rules, timers and cron jobs, units that start by themselves.
- [ ] Chosen files and folders by checksum, for example the settings of SSH, the web server and the mail server. Changes by the package manager are recognised as such.
- [ ] Known holes in installed packages, from the lists of the distribution: only those that have a repair and concern a program that listens to the outside.
- [ ] Blocklists: whether an own mail server stands on one. SPF, DKIM and DMARC of the own domains.
- [ ] A weekly look back: what was new, and what is still open.

**Done when**
- [ ] A login from a new network, a new key and a new account are each reported within two minutes.
- [ ] An ordinary week with updates sends fewer than three messages.
- [ ] Neither the database nor a mail holds a private key, a password or an argument of a program.

This tells about changes; it does not replace protection. Somebody with root on a server can silence its agent, and
that silence is then the message.
