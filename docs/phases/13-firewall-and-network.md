# Phase 13: Firewall and network

**Goal:** open is what should be open, and nothing else. A change is noticed within minutes.

**Tasks**
- [x] **Seen from outside:** the watcher tries the ports of the own hosts, IPv4 and IPv6: the usual ones every hour, all of them every night, slowly. Compared with the agreed list.
- [x] **Seen from inside:** which program listens on which address and port, and whether this is new.
- [x] **The rules:** nftables, iptables and ufw as readable text, compared with the agreed state. A firewall that was switched off is an alarm at once.
- [x] **Both together:** "open from outside, but no rule allows it" finds what neither side sees alone, such as ports that Docker opens past the firewall, or a forwarding in the router.
- [x] Rules of the cloud provider through its API, with a token that may only read.
- [x] What was refused: counts by port and country of the network, and unusual jumps. Bans of fail2ban or CrowdSec.
- [x] WireGuard: when each peer was last seen, and new peers.
- [x] "That was me" makes a change the agreed state, with a note; an announced time of work keeps changes quiet and lists them afterwards.

**Done when**
- [ ] A port opened for a test is reported within an hour from outside and within two minutes from inside.
- [x] A deleted rule and a stopped firewall are reported.
- [x] A restart of the server, which loads the same rules in another order, is not reported.
- [x] Counters in the rules never count as a change.

It only watches. Changing rules from here is left out on purpose: see D7.

**How to use it:** the agent (phase 12) reports who listens, the rules and the peers by itself. On the page of the server, look through what was
found and press "It is right like this". Under "Look from outside" choose the addresses to be tried. Under Settings, Providers enter a token that
may only read. If something differs later: "That was me", with a note.

**Tried in a test machine, 31 December 2026:** a new port was told after 66 and 87 seconds from inside. A firewall that was switched off was told after 1 minute 52 seconds.
A deleted rule was told after 4 minutes, because what is gone gets two minutes to come back. From outside the usual ports are tried every hour; that ran only against
targets of the tests, so the first line stays open until a server is watched from another one.

**Notes**
- The first state that is found is what later ones are compared with, so nothing is missed before the owner has looked. Until then the page says "Not looked at yet".
- New or changed is an incident; gone is one message after two minutes, and not in the first five minutes after a start of the server, when half of it is not
  there yet. A firewall that is off is told with the first report.
- The agent looks a second time after 15 seconds before it says that something changed, and sends the lines only then, and once an hour.
- **The order of rules is not compared.** A restart may change it, and that must stay quiet. So a rule that was moved below another one is not noticed.
- Messages say how many rules changed, never which ones, and no address. All of it stands in the panel, and who looked is in the audit log.
- From outside only TCP is tried: an open UDP port does not answer, so nothing can be said about it. From inside UDP is seen too, except for the high
  ports that programs open for their own questions.
- Only addresses that the agent has shown to be the server's own can be tried, a hundred ports at a time. All ports of one address take about half an hour.
- Behind the same router, or on the watcher's own server, "from outside" is not outside: the firewall may let that through. Then a port can look open that is not.
- Countries of refused packets are told only if the server has the package `tor-geoipdb`; nothing is asked on the internet for it. The firewall must log what it refuses.
- Providers: DigitalOcean and Hetzner. Tested with answers as in their documentation, not yet with a real account.
