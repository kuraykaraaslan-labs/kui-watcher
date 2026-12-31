# Phase 13: Firewall and network

**Goal:** open is what should be open, and nothing else. A change is noticed within minutes.

**Tasks**
- [ ] **Seen from outside:** the watcher tries the ports of the own hosts, IPv4 and IPv6: the usual ones every hour, all of them every night, slowly. Compared with the agreed list.
- [ ] **Seen from inside:** which program listens on which address and port, and whether this is new.
- [ ] **The rules:** nftables, iptables and ufw as readable text, compared with the agreed state. A firewall that was switched off is an alarm at once.
- [ ] **Both together:** "open from outside, but no rule allows it" finds what neither side sees alone, such as ports that Docker opens past the firewall, or a forwarding in the router.
- [ ] Rules of the cloud provider through its API, with a token that may only read.
- [ ] What was refused: counts by port and country of the network, and unusual jumps. Bans of fail2ban or CrowdSec.
- [ ] WireGuard: when each peer was last seen, and new peers.
- [ ] "That was me" makes a change the agreed state, with a note; an announced time of work keeps changes quiet and lists them afterwards.

**Done when**
- [ ] A port opened for a test is reported within an hour from outside and within two minutes from inside.
- [ ] A deleted rule and a stopped firewall are reported.
- [ ] A restart of the server, which loads the same rules in another order, is not reported.
- [ ] Counters in the rules never count as a change.

It only watches. Changing rules from here is left out on purpose: see D7.
