# Phase 15: Control room

**Goal:** one page answers "is everything all right?", and one more "what happened?"

**Tasks**
- [x] A map: host, containers, services, sites, domains, certificates, databases and backups, found from what the agents and kui-deployer say, and completed by hand. It gives the dependencies for "one cause, one message".
- [x] Overview: open incidents, what needs attention soon (certificates, disks, updates, domains, contracts), and what is new. Empty when all is well.
- [x] One time line of everything: deployments, restarts, logins, changes of rules, incidents, changes on pages. An incident shows what happened in the ten minutes before it.
- [x] Search over hosts, sites, addresses, ports and events.
- [x] Notes and steps beside each host and site: "what to do when this is down", also in the message.
- [x] Contracts and costs: providers, domains and services with end and price; a reminder before they renew.
- [x] A view for a screen on the wall and for the phone, without anything secret on it.
- [x] A morning mail, only if there is something to say.

**Done when**
- [ ] For three real outages the cause was visible on the page of the incident.
- [x] A new server is complete on the map ten minutes after its agent was installed, without typing.

**What was built, 31 December 2026**
- **Map:** a site stands on the server whose agent reports the address that answered. Sites behind a proxy, whose address is another one, are put there by hand (About the site, Runs on). An address that two servers have, such as the one of a container bridge, says nothing. Containers, databases, web servers and backups come from the agent, projects from kui-deployer.
- The place counts for "one cause, one message": a server that is away and a site on it are one incident, also if the site was put there by hand.
- **Overview:** incidents, then what needs attention (slow, ends soon, contracts, states that nobody agreed to yet, connections that fail), then what is new since yesterday. Without any of them it is one sentence.
- **Time line:** read from where things are kept anyway. Only deployments are kept anew, for a year, because kui-deployer forgets them. The incident shows ten minutes before its first failure and two minutes after it, because agents tell once a minute. What happened on the same server is marked.
- **Search** treats every sign as a letter. It shows only what the panel shows elsewhere.
- **Notes:** "What to do when it is down" goes out with the first message and the reminders, "Notes" stay in the panel. Both are in the export.
- **Contracts** are entered by hand; no provider is asked about prices. One that renews by itself moves on to its next end. A reminder goes to the channels without tags.
- **Wall screen:** names and states, no addresses and no reasons. It says so when it has had no answer for a minute. The browser must be signed in; for a screen that must not be, there are the status pages.
- **Morning mail:** at eight, to mail channels with summaries, only if something is down or something new came since yesterday at eight.

**Checked with** `tests/control.integration.test.ts`, `modules/map/map.build.test.ts`, `modules/contract/contract.dates.test.ts` and a walk through all pages, light, dark and on a phone. A test machine with 17 services was complete on the map about a minute after its agent was installed. One of the three real outages has been, two are still to come.

**Real outages**
1. **1 January 2027, a whole server away for 17 hours and 25 minutes, 12 sites.** One incident for all 12, which failed within 21 seconds of each other. The page said "There is no way to the server" at each of them: the server could not be reached, and it was not the sites. Why it was away the page could not say, because no agent runs there.
   - **Wrong:** for the last ten minutes the server answered only now and then, after 6 to 20 seconds. Five sites came back and fell again, and that made three more incidents while the first one was still open. Now what falls again within 30 minutes goes back into its incident, as long as that one is open.
   - **Missing:** that all 12 have one address had to be looked up at each watch. Now the page of the incident says it, and whether anything else is watched there.
   - An update of kui-deployer on that server right after it was back made no false alert.
