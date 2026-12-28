# One-time server setup

The site used to be static files served by Caddy. It is now a small Node app (port 3100) that
Caddy proxies to. Do these steps once on the server **before** pushing this version
to `main`; otherwise the deploy's health check fails and it rolls back.

Commands assume Ubuntu/Debian and that the GitHub deploy user is called `deploy`.
Adjust names to match the server.

## 1. Node.js 24 for this site only

The site needs Node 22.13 or newer. Don't upgrade the server's own Node if other apps use it.
Install Node 24 into `/opt/node24` for this site only (the service file points there):

```sh
case $(uname -m) in x86_64) A=x64;; aarch64) A=arm64;; esac
V=v24.24.0
cd /tmp && curl -fsSLO https://nodejs.org/dist/$V/node-$V-linux-$A.tar.xz
sudo mkdir -p /opt/node24 && sudo tar -xJf node-$V-linux-$A.tar.xz -C /opt/node24 --strip-components=1
/opt/node24/bin/node --version
```

Each release already contains its npm package, so the server has no `npm install` step.

The server must be allowed to make outgoing connections to the mail server set in the
admin panel (usually port 465 or 587) for enquiry emails to work.

## 2. Service user and data folder

```sh
sudo useradd --system --no-create-home --shell /usr/sbin/nologin fnf
sudo mkdir -p /var/www/fnf/data
sudo chown fnf:fnf /var/www/fnf/data
sudo chmod 750 /var/www/fnf/data
```

`/var/www/fnf/data` holds everything edited in the admin panel: `site.db` (content, history,
users, enquiries) and `uploads/` (images). It sits outside `releases/`, so deploys and
rollbacks never touch it. The email sending password entered in the admin panel is stored in
`site.db` too, so keep the folder private (owned by `fnf`, mode 750). **Back this folder up regularly**, for example nightly:

```sh
sudo sqlite3 /var/www/fnf/data/site.db ".backup '/backups/fnf-$(date +%F).db'"
sudo rsync -a /var/www/fnf/data/uploads/ /backups/fnf-uploads/
```

## 3. systemd service

```sh
sudo cp deploy/fnf.service /etc/systemd/system/fnf.service
sudo systemctl daemon-reload
sudo systemctl enable fnf
```

Let the deploy user restart it without a password (check the path with `which systemctl`):

```sh
echo 'deploy ALL=(root) NOPASSWD: /usr/bin/systemctl restart fnf' | sudo tee /etc/sudoers.d/fnf-deploy
sudo chmod 440 /etc/sudoers.d/fnf-deploy
```

## 4. Caddy

Replace the site's block in `/etc/caddy/Caddyfile` with the one in `deploy/Caddyfile`
(proxy to `127.0.0.1:3100`, falling back to the release's files while the app is down). Other
sites on the server are not touched. Check the file before applying it:

```sh
caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile && sudo systemctl reload caddy
```

## 5. First deploy and first administrator

Push to `main`. The workflow uploads the release, switches `current` to it, restarts `fnf`
and checks `/api/health`. On first start the app loads the content and images migrated
from the old static page.

Then create the first administrator. You'll be asked for a password of at least 8 characters:

```sh
cd /var/www/fnf/current
sudo -u fnf DATA_DIR=/var/www/fnf/data /opt/node24/bin/node scripts/create-admin.js yourname
```

Sign in at `https://www.fnfcorporation.com/admin/`. From there, add other users under
**Users**. Nobody needs the server again for content changes. Run the same command
later to reset a forgotten administrator password.

## Troubleshooting

```sh
sudo systemctl status fnf
sudo journalctl -u fnf -n 100 --no-pager
curl -s http://127.0.0.1:3100/api/health
```
