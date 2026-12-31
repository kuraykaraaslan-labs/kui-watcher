# Phase 8: Certificates, names and jobs

**Goal:** a warning before something ends, and about what did not happen.

**Tasks**
- [x] `CERTIFICATE`: end date, chain and name; also automatically for every HTTPS watch. Warning at 21, 7 and 1 days.
- [x] `DOMAIN`: end of the registration by RDAP; registries without it are "unknown", never "fine".
- [x] `DNS`: a record says what it should; a change of name servers.
- [x] `TCP`: a port answers, for example mail (with the greeting).
- [x] `HEARTBEAT`: a secret address that a job calls; expected rhythm and tolerance; start and failure can be reported, too.

**Done when**
- [x] A backup job that was left out on purpose is reported.
- [x] An expired, a wrong and an incomplete certificate are told apart.

**Notes**
- A warning is sent only in the last quarter of a lifetime, so a certificate that lives for a few days does not warn all the time. Several
  watches of the same server send it once.
- A certificate that has ended, is for another name, or comes without its chain is a failure with a name of its own, also in a normal
  watch of a site.
- The registry of a name comes from the list of IANA. "Unknown" and "the registry did not answer" are shown, and are never an incident.
- `DNS` without an expected value reports every change in the inbox, after it was seen twice. With one, a difference is an incident.
- A job calls `/api/beat/<secret>`, or `/start` and `/fail` behind it. It is late after its rhythm and the tolerance; one that has begun and
  does not end within the tolerance is reported too. A job that begins too late is well again when it has ended.
- If the watcher itself was away when the job should have called, nothing is claimed and the job gets its whole time again.
- Tried with an authority of our own for the certificates; with real answers for a registration and for name servers.
