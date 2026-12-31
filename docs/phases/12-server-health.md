# Phase 12: Server health

**Goal:** a small agent tells how each server is, and the panel says what needs attention.

**Tasks**
- [x] The agent, as in section 7 of the architecture: one file, a user of its own, no open port, no orders. Installed with one line that the panel shows, with a token that is shown once.
- [x] Every minute: load, CPU, memory, swap, space and inodes of each disk, traffic and errors of the network, temperature, uptime.
- [x] Power: mains or battery, and how long it lasts. A home server that runs on battery is a warning, before it is away. *Tried with files like those of the kernel and answers like those of a UPS; a real one waits for an installation.*
- [x] Services: failed units, units that restart again and again, chosen units that must run, timers that did not run.
- [x] Known services are found by themselves and asked whether they do their work, not only whether they run. The owner confirms which ones matter. *In a test machine PostgreSQL, WireGuard, OpenVPN, Redis, MariaDB, nginx, Postfix, Docker, fail2ban, SSH, cron, time and names were real. Caddy, Stalwart, Dovecot, Incus, CrowdSec and any replication wait for a server that has them.*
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
- [x] Every hour: security updates and a needed restart, health of the disks (SMART), RAID, clock, end of support of the system. *Real disks and a real RAID wait for an installation: a test machine has none.*
- [x] Containers and virtual machines (Incus, Docker): which run, and what they use: memory and processor. *Incus waits for a server that has it.*
- [x] Age of the newest file in chosen backup folders.
- [x] At an alarm: the five programs that use most, by name only.
- [x] Limits with defaults that look ahead: "full in 3 days", "short of memory for 10 minutes". Own limits per host.
- [x] A host that falls silent: together with its sites one incident. Its reports from the outage arrive later and show whether it was off, restarted or only without a network.
- [x] Panel: hosts at a glance; one host with its course over a day, a week and a year; one page for each service with its few values as curves, and the incidents marked in them.
- [x] **Small on purpose:** the pages are ready-made. No query language, no dashboards to build, at most ten values per service, and each has a sensible limit from the start.

**Done when**
- [x] A disk that is being filled is reported before it is full, and a stopped service within two minutes.
- [x] PostgreSQL that runs but takes no more connections, a WireGuard peer that fell silent and a stopped OpenVPN are each reported within five minutes.
- [x] A server is unplugged from the network for 15 minutes: one message, and afterwards no gap in its values.
- [ ] The agent stays below 30 MB and 0.5% of a CPU for a week.
- [x] With the token of a host nothing can be read and nothing written for another host.

**How to add a server:** Servers, "Add a server", and enter the line that is shown on that server. After a minute the panel lists the services
that were found there; choose those that matter. `curl … | sudo bash -s -- --remove` takes the agent away.

**Settings of the agent** in `/etc/kui-watcher-agent/config.json`; then `systemctl restart kui-watcher-agent`:

```json
{
  "panel": "https://watcher.example.com", "token": "…",
  "backups": ["/srv/backups"],
  "nginx": { "status": "http://127.0.0.1:8080/status" },
  "redis": { "password": "…" },
  "mysql": { "defaultsFile": "/etc/kui-watcher-agent/mysql.cnf" }
}
```

`python3 /usr/local/lib/kui-watcher-agent/agent.py show` prints what is sent.

The password of Redis goes only through its own socket, or to a port that belongs to `root`, `redis` or `valkey`. If it runs as somebody else, name that
account: `"redis": { "password": "…", "user": "…" }`.

**Tried on 31 December 2026** in a test machine (Ubuntu 24.04, 2 slow emulated processors):
- nginx stopped: told after 54 seconds. A disk that filled by 1% a minute: told at 77%. OpenVPN stopped: 91 seconds. A silent peer: 4.6 minutes.
  PostgreSQL with all connections in use: within a minute.
- About 16 minutes without a network: one incident, and the values of that time came afterwards.
- A restart: no message about services, ports or rules that were only late.
- The agent took 13 to 16 MB for itself; the kernel counts up to 70 MB with the files that it keeps for it. A week on a real server is still to come.
- **Found by it:** on a very busy machine lists came too late, and everything in them counted as gone. Now it says that it does not know.

**Notes**
- A UPS is read through Network UPS Tools, if the server has it (`upsc`).
- Caddy counts its answers only if its settings turn on `metrics`.
- The curl line holds the token, so it stays in the history of that shell. Whoever has it can send wrong values for this one server, and nothing else.
- Chosen by default, because each server has them: is it there, disks, memory, load, failed units, power, hardware, updates. Deleted ones do not come back
  by themselves, but are offered again.
- A disk is an alarm at 97%, or from 75% on if it would be full within an hour; attention at 90%, or if it would be full within 3 days.
- "Time since the last vacuum" of PostgreSQL is told as how much of its transaction numbers is used up, because that is what stops the database.
- The configuration of nginx and Caddy: nginx is asked with `nginx -t` every 10 minutes. Caddy checks it when it loads it, so only its administration is asked.
- What a silent server had is "not measured" until it reports again: nobody is told ten times that the same machine is away.
- If all servers are silent at once, the message says that perhaps the panel cannot be reached.
- Watches of servers are not in the exported file, because they belong to a token that is shown once. Keys for programs cannot open servers.
