# Phase 14: Security events

**Goal:** you hear of a login or a change that was not yours.

**Tasks**
- [x] SSH: every successful login with account, key and network; a message only when the account, the key or the network is new. Failed ones as counts.
- [x] Use of root rights by an account that never did so before.
- [x] Agreed state of: accounts and groups with special rights, authorized keys (as fingerprints), sudo rules, timers and cron jobs, units that start by themselves.
- [x] Chosen files and folders by checksum, for example the settings of SSH, the web server and the mail server. Changes by the package manager are recognised as such.
- [x] Known holes in installed packages, from the lists of the distribution: only those that have a repair and concern a program that listens to the outside.
- [x] Blocklists: whether an own mail server stands on one. SPF, DKIM and DMARC of the own domains.
- [x] A weekly look back: what was new, and what is still open.

**Done when**
- [x] A login from a new network, a new key and a new account are each reported within two minutes.
- [ ] An ordinary week with updates sends fewer than three messages.
- [x] Neither the database nor a mail holds a private key, a password or an argument of a program.

This tells about changes; it does not replace protection. Somebody with root on a server can silence its agent, and
that silence is then the message.

**How to use it:** the agent tells all of it by itself. On the page of the server look through what was found and press "It is right like this".
More files or folders: `"files": ["/etc/my-app"]` in `/etc/kui-watcher-agent/config.json`. For the mail of a domain add a watch of the kind "Mail of a domain".

**Tried in a test machine, 31 December 2026:** a new account, its new key and its first login were told together after 1 minute 41 seconds.

**Notes**
- Logins come from the log of systemd (`sshd`, `login`, `sudo`, `su`, `pkexec`), the first time of the last seven days: these count as known. The same login within an
  hour is one. Only the network leaves the server (/24, or /48 for IPv6), never the address, and of `sudo` never the command.
- A network counts as known for the whole server, not for each account, or a journey would be many messages. A sign-in by password is a line of its own.
- Failed logins are a count of the last hour. Ten times the usual, and at least 200, is worth a message; choose "Refused logins" under "Found on it".
- Of a command in `sudo` or `cron` only the program is told, with a mark of six characters that shows when the rest is another one.
- A file, unit or cron script that is as its package brought it says so instead of a checksum, so updates are no change. A new unit or timer of a package is one message, no incident.
  Tools that write settings by themselves, such as kui-deployer for the web server, are told: name them under "Left out" of the watch if that is too much.
- **Known holes** need no list of our own: a package that waits from the security archive has a repair, and it counts if a program that others reach has loaded it.
  It is told after a day, because updates of the night need that long. Programs that still run an older version are told after a week. How bad a hole is, is not known.
- Blocklists are asked by DNS. Some of them do not answer through large public name servers; each has to know its own test entry first, or it is left out. Only IPv4.
  SPF is read, but not followed into other domains.
- The look back comes on Mondays at nine to e-mail channels with "Summaries", and says what was new and what is still open.
- Messages name ports without their address, and only how many holes there are; which ones is on the page of the server.
- Not seen: units and jobs of single users of systemd, one-time jobs of `at`, programs changed on the disk outside of the listed folders, and servers without the log of systemd.
- The ordinary week was played through in a test (one message: the look back). A real week is still to come.
