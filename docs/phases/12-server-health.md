# Phase 12: Server health

**Goal:** a small agent tells how each server is, and the panel says what needs attention.

**Tasks**
- [ ] The agent, as in section 7 of the architecture: one file, a user of its own, no open port, no orders. Installed with one line that the panel shows, with a token that is shown once.
- [ ] Every minute: load, CPU, memory, swap, space and inodes of each disk, traffic and errors of the network, temperature, uptime.
- [ ] Power: mains or battery, and how long it lasts. A home server that runs on battery is a warning, before it is away.
- [ ] Services: failed units, units that restart again and again, chosen units that must run, timers that did not run.
- [ ] Known services are found by themselves and asked whether they do their work, not only whether they run. The owner confirms which ones matter:
  - **PostgreSQL:** takes connections, how many are in use of how many, the longest running query, size of each database, replication delay, time since the last vacuum.
  - **WireGuard:** the interface is up, and each peer with its last handshake and traffic. A peer that should always be there and falls silent is an alarm; a laptop is not.
  - **OpenVPN:** each server and client instance is up, who is connected and since when, and days left of its certificates.
  - **Redis:** answers, memory of its limit, keys thrown out for lack of space, last save.
  - **MySQL, MariaDB:** answers, connections of the limit, slow queries, replication delay.
  - **nginx, Caddy:** the configuration is valid, open connections, answers per second and the share of 5xx.
  - **Mail (Postfix, Stalwart, Dovecot):** ports answer, length of the queue and age of its oldest mail.
  - **Docker, Incus:** which containers run, restart in a circle or are unhealthy, and what they use.
  - **fail2ban, CrowdSec:** runs, and how many are banned now.
  - **SSH, cron, time synchronisation, DNS resolver:** run and answer; without them the others fail in strange ways.
  - **Any other unit** by its name: runs, restarts, memory. A service not in this list needs no new code for that.
  What needs a login gets a user that may only read the state (`pg_monitor` in PostgreSQL). Keys and passwords never leave the server.
- [ ] Every hour: security updates and a needed restart, health of the disks (SMART), RAID, clock, end of support of the system.
- [ ] Containers and virtual machines (Incus, Docker): which run, and what they use.
- [ ] Age of the newest file in chosen backup folders.
- [ ] At an alarm: the five programs that use most, by name only.
- [ ] Limits with defaults that look ahead: "full in 3 days", "short of memory for 10 minutes". Own limits per host.
- [ ] A host that falls silent: together with its sites one incident. Its reports from the outage arrive later and show whether it was off, restarted or only without a network.
- [ ] Panel: hosts at a glance; one host with its course over a day, a week and a year; one page for each service with its few values as curves, and the incidents marked in them.
- [ ] **Small on purpose:** the pages are ready-made. No query language, no dashboards to build, at most ten values per service, and each has a sensible limit from the start.

**Done when**
- [ ] A disk that is being filled is reported before it is full, and a stopped service within two minutes.
- [ ] PostgreSQL that runs but takes no more connections, a WireGuard peer that fell silent and a stopped OpenVPN are each reported within five minutes.
- [ ] A server is unplugged from the network for 15 minutes: one message, and afterwards no gap in its values.
- [ ] The agent stays below 30 MB and 0.5% of a CPU for a week.
- [ ] With the token of a host nothing can be read and nothing written for another host.
