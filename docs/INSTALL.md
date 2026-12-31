# Installing it on a server

It needs a Debian 12 or newer, or an Ubuntu 22.04 or newer (x86_64), with 4 GB of memory (building a version takes up to 3.5 GB for some minutes; running it takes far less). **Not on a machine that it watches,**
and best at another provider. Other things may run there: it brings its own Node, keeps to its own folders, users and database, and
all of it together may use 1.5 GB of memory and only the CPU that the others leave.

A PostgreSQL that is there is used; one that is switched off stays off, and kui-watcher gets a cluster of its own beside it.

It does not touch the web server, the DNS records, or firewall rules that are not its own.

## Install

On a computer with this repository:

```bash
git archive --format=tar.gz --prefix="$(git rev-parse --short=12 HEAD)/" -o kui-watcher.tar.gz HEAD
```

Copy `kui-watcher.tar.gz` to the server and write a file `settings` there. It holds secrets, so make it with `install -m 600 /dev/null settings` first. Its lines must look exactly like this, with single quotes:

```bash
PANEL_URL='https://watcher.example.com'
SSO_ISSUER='https://id.example.com'
SSO_CLIENT_ID='kui-watcher'
SSO_CLIENT_SECRET='...'
SSO_REDIRECT_URI='https://watcher.example.com/api/auth/sso/callback'
SMTP_URL='smtps://watcher%40example.com:password@mail.example.com:465'
MAIL_FROM='watcher@example.com'
TIME_ZONE='Europe/Istanbul'
```

Then, as root:

```bash
tar -xzf kui-watcher.tar.gz --no-same-owner && bash ./*/server/install.sh settings && rm settings
```

Then:

1. Point the name to the server, and put a web server with HTTPS in front of `127.0.0.1:3500`:
   [nginx.conf.example](../server/etc/nginx.conf.example), or two lines for Caddy: `watcher.example.com {` `reverse_proxy 127.0.0.1:3500 }`.
2. Sign in. At first the roles `administrators`, `administrator` and `admin` of the other site open the panel; if one of these means something else
   there, refuse it under Settings, Who may sign in, once you are in with another one. Then add the ways to tell you under Settings, Who is told. Send a test through each.
3. Add the sites: paste one address per line, with a name after it.
4. Set up the watchman, below.

**Keep a copy of `/etc/kui-watcher/env` somewhere else.** Without its `SETTINGS_ENCRYPTION_KEY` the stored tokens and headers
cannot be read again.

### A server with less memory

Running takes about 400 MB with the database. Only the building needs 4 GB, and another computer can do that (Linux on x86_64, with Node 24):

```bash
server/pack.sh
```

Copy the `kui-watcher-<commit>-built.tar.gz` that it writes instead of the archive above. Everything else is the same.

## Change a setting

Edit `/etc/kui-watcher/env`, then `systemctl restart kui-watcher-worker kui-watcher-web`. The `settings` file only fills in what is
not there yet.

A mail server with `smtp://` must offer encryption (STARTTLS), or no mail is sent; only on the machine itself it is not needed.

Addresses inside your own network are refused. To allow one, name it in `/etc/kui-watcher/fetcher.env`
(`FETCHER_ALLOWED_TARGETS='10.0.0.5:8080'`), then `systemctl restart kui-watcher-firewall kui-watcher-fetcher`. If there is a
browser, run `kui-watcher-browser on` once more, so that it knows of it as well.

## The browser, if you need it

Some pages are empty until their scripts have run, and the panel can show a picture of how each watched page looks now. For both there is a
browser that is off at first:

```bash
kui-watcher-browser on
```

It takes about 400 MB on the disk and up to 900 MB of memory while a page is open, besides the 1.5 GB above. One page is open at a
time, each in a new browser that is thrown away afterwards. `kui-watcher-browser off` removes it.

## The agent on your servers

In the panel, under Servers, add a server. It shows one line to enter on that server as root, and a token, shown once, that the line asks for. The
agent has a user of its own, opens no port and takes no orders. What it sends: `python3 /usr/local/lib/kui-watcher-agent/agent.py show`.
The same line without the `-` at its end brings it up to date, and with `--remove` instead of the address it is gone again.

## Update, and go back

The same steps as above, without `settings`. The new version is built next to the running one, the database is backed up, and only
then does it switch. If the database cannot be brought up to date, the version before goes on. If the new one does not please:

```bash
kui-watcher-back
```

It takes back the changes of the database as well. What only the newer version stored is in the backup made just before.

## Backups

Every night `kui-watcher-backup` writes the database and the settings to `/var/backups/kui-watcher`; the seven newest are kept.
**They hold every secret.** The single checks of the last 14 days are not in them. Copy them to another machine by the way you have.

On a new server: install it as above, then

```bash
kui-watcher-restore /path/to/<time> --replace-everything
```

Everybody has to sign in again. Keys, roles and tokens that were taken away after that backup are back with it: look through them.

## The watchman

Somebody has to notice when kui-watcher itself is away. On a **third** machine, with the files of [server/outside](../server/outside):

```bash
install -m 755 watch.sh /usr/local/bin/kui-watcher-watchman
install -m 644 kui-watcher-watchman.{service,timer} /etc/systemd/system/
install -d /etc/kui-watcher-watchman && echo 'https://watcher.example.com/api/health' > /etc/kui-watcher-watchman/address
install -m 600 /dev/null /etc/kui-watcher-watchman/smtp.curl    # and fill it in, as below
systemctl enable --now kui-watcher-watchman.timer
```

```
url = "smtps://mail.example.com:465"
user = "watchman@example.com:password"
mail-from = "watchman@example.com"
mail-rcpt = "you@example.com"
```

It writes after three failures in a row, and once when kui-watcher is back. If a machine already runs the `watch.sh` of kui-deployer,
one more line with the address in its list of sites does the same.

## A second place

With a small program on a server at another provider, "down" is said only when a site fails there too. It also watches kui-watcher itself, so
that machine does not need the script above. Add the place in the panel under Settings, "Other places"; it shows the token once. Then, on your own
computer with Node 24, and on that server as root:

```bash
npm ci && npm run build:place                                   # writes dist/kui-watcher-place.mjs
scp dist/kui-watcher-place.mjs server/outside/{place.sh,kui-watcher-place.service} root@other.example.com:place/
```

```bash
install -m 600 /dev/null place/settings
cat > place/settings <<'END'
PANEL_URL='https://watcher.example.com'
PLACE_TOKEN='the token that the panel showed'
SMTP_URL='smtps://name:password@mail.example.com:465'
MAIL_FROM='watchman@example.com'
MAIL_TO='you@example.com'
END
bash place/place.sh place/settings && rm place/settings
```

The three lines for the mail may be left out; then nobody is told if kui-watcher itself is away. `bash place/place.sh` without settings
installs a newer version, and `--remove` takes everything away again.

## Where things are

| Place | Holds |
|---|---|
| `/etc/kui-watcher` | Settings; `fetcher.env` is the part without secrets |
| `/opt/kui-watcher` | The versions, and Node |
| Database `kui_watcher` | Everything else |
| `/var/backups/kui-watcher` | Backups |

| Service | |
|---|---|
| `kui-watcher-web`, `kui-watcher-worker` | The panel; schedule, decisions and messages |
| `kui-watcher-fetcher` | The only part that opens addresses. It has a user of its own, no secrets, and no way into private networks |
| `kui-watcher-browser` | Only after `kui-watcher-browser on`: the same for pages that need a browser, with another user of its own |
| `kui-watcher-firewall` | The rules for these users. `kui-watcher-firewall show` prints them |

What happened: `journalctl -u 'kui-watcher-*'`. A command with its settings: `kui-watcher-run npm run migration:show`.
