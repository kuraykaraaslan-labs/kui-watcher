# Phase 12: Server health

**Goal:** a small agent tells how each server is, and the panel says what needs attention.

**Tasks**
- [ ] The agent, as in section 7 of the architecture: one file, a user of its own, no open port, no orders. Installed with one line that the panel shows, with a token that is shown once.
- [ ] Every minute: load, CPU, memory, swap, space and inodes of each disk, traffic and errors of the network, temperature, uptime.
- [ ] Power: mains or battery, and how long it lasts. A home server that runs on battery is a warning, before it is away.
- [ ] Services: failed units, units that restart again and again, chosen units that must run, timers that did not run.
- [ ] Every hour: security updates and a needed restart, health of the disks (SMART), RAID, clock, end of support of the system.
- [ ] Containers and virtual machines (Incus, Docker): which run, and what they use.
- [ ] Age of the newest file in chosen backup folders.
- [ ] At an alarm: the five programs that use most, by name only.
- [ ] Limits with defaults that look ahead: "full in 3 days", "short of memory for 10 minutes". Own limits per host.
- [ ] A host that falls silent: together with its sites one incident. Its reports from the outage arrive later and show whether it was off, restarted or only without a network.
- [ ] Panel: hosts at a glance; one host with its course over a day, a week and a year.

**Done when**
- [ ] A disk that is being filled is reported before it is full, and a stopped service within two minutes.
- [ ] A server is unplugged from the network for 15 minutes: one message, and afterwards no gap in its values.
- [ ] The agent stays below 30 MB and 0.5% of a CPU for a week.
- [ ] With the token of a host nothing can be read and nothing written for another host.
