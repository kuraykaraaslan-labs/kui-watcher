# Phase 8: Certificates, names and jobs

**Goal:** a warning before something ends, and about what did not happen.

**Tasks**
- [ ] `CERTIFICATE`: end date, chain and name; also automatically for every HTTPS watch. Warning at 21, 7 and 1 days.
- [ ] `DOMAIN`: end of the registration by RDAP; registries without it are "unknown", never "fine".
- [ ] `DNS`: a record says what it should; a change of name servers.
- [ ] `TCP`: a port answers, for example mail (with the greeting).
- [ ] `HEARTBEAT`: a secret address that a job calls; expected rhythm and tolerance; start and failure can be reported, too.

**Done when**
- [ ] A backup job that was left out on purpose is reported.
- [ ] An expired, a wrong and an incomplete certificate are told apart.
