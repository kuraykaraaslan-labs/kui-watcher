# Phase 11: Connections

**Goal:** it knows what the other tools know.

**Tasks**
- [x] kui-deployer: its domains are offered as watches; a running deployment is not an incident; a new incident names the deployment just before it.
- [x] Webhooks for incidents and changes, signed, repeated on failure.
- [x] API with keys that can be limited to reading; import and export of all watches as one file.
- [x] Badge with the uptime for a README.

**Done when**
- [x] A new domain in kui-deployer is watched after one click.
- [x] The exported file rebuilds all watches on an empty installation.

**Tried against kui-deployer itself, 31 December 2026**, a copy with a database of its own: the token was made there under Settings, Watchers, and the address
is `<its panel>/api/watch`. A new domain was offered after 23 seconds and had its first check half a second after the click; one that still waited for its DNS record
was not offered. A deployment was seen while it ran and when it had ended. With the token taken back the panel says "Answered with 401".
The domains were test names without an address, so the checks themselves failed as they should.

## What kui-deployer has to answer

One address, of its own choice, that is entered in the panel together with a token. The watcher asks it with `GET` and
`Authorization: Bearer <token>`, every minute, and every 4 seconds while something is being deployed or an incident is about to be told.
Redirects are not followed. The answer comes within 10 seconds, with status 200, and is at most 2 MB of JSON:

```json
{
  "domains": [{ "name": "shop.example.com", "project": "shop" }],
  "deployments": [
    {
      "project": "shop", "number": 41, "status": "RUNNING",
      "commit": "abc1234", "message": "Fix the cart",
      "startedAt": "2030-01-01T12:00:00.000Z", "finishedAt": null
    }
  ]
}
```

- `domains`: all that should be watched, without wildcards. `project` is the same word in both lists; it is shown to the owner.
- `deployments`: all that run now, and those that ended in the last hour. Older ones do no harm.
- `status`: `RUNNING` from the moment the site can be disturbed until it answers again, then `READY` or `FAILED`. What waits, was cancelled or was
  skipped is left out.
- `commit` and `message` may be `null` or missing. Times are ISO 8601 with a zone. More fields are ignored.
- The token opens this list and nothing else, and can be taken back.

**Notes**
- A failure during a deployment is stored as an incident, but told only if the site is still down 45 seconds after the deployment ended. One that is said to
  run for more than 30 minutes is no excuse any more. If other sites are down as well, they are told at once.
- If kui-deployer does not answer, a message waits 15 seconds for it at most.
- "Just before" is 30 minutes.
- A key opens sites, watches, incidents, changes, maintenance, export and import. All other parts need a person: channels, places, status pages, roles, the
  audit log and the keys themselves. New parts of the API are closed to keys until they are listed in `api_key.types.ts`.
- A key works as long as who made it is an administrator, had an accepted role at the last sign-in, and signed in during the last 90 days. If not, it
  sleeps until the next good sign-in. Each change that is made with a key stands in the audit log.
- A key gets addresses without what stands behind the question mark (`?hidden`; sent back like this, the address stays as it is), nothing of servers, and
  not the address of a job. It cannot change an address that a status page links.
- The export holds no channels: their names are in it, and are found again by name. Without "with secrets" the watches that need headers are paused
  after the import, and jobs get a new address. A key never gets secrets.
- A badge exists only for what a published status page shows, under the name there.
