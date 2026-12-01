# Deployment

Requirements: Node.js ≥ 22.13 (uses the built-in `node:sqlite`), a reverse proxy with TLS (WebSocket pass-through), a persistent `DATA_DIR`.

## Plain Node
```bash
npm ci && npm run build
PORT=3041 DATA_DIR=/var/lib/openmoral ADMIN_EMAIL=you@example.org node --disable-warning=ExperimentalWarning server/index.js
```
On the first start with an empty database the admin account is created. Unless `ADMIN_PASSWORD` is set, a random password is written to `$DATA_DIR/admin-credentials.txt` (mode 0600). Change it, then delete the file. Further users join through invitation links created in the admin UI.

## systemd (user or system unit)
```ini
[Unit]
Description=OpenMoral
After=network.target

[Service]
WorkingDirectory=/opt/openmoral
EnvironmentFile=/etc/openmoral.env        # see .env.example
ExecStart=/usr/bin/node --disable-warning=ExperimentalWarning server/index.js
Restart=always
RestartSec=2

[Install]
WantedBy=multi-user.target
```

## Caddy
```caddyfile
moral.example.org {
	encode zstd gzip
	reverse_proxy 127.0.0.1:3041
}
```
Caddy proxies WebSockets automatically. For nginx add `proxy_set_header Upgrade $http_upgrade; proxy_set_header Connection "upgrade"; proxy_set_header Host $host;` – the Host header must be preserved because the server compares it with the request `Origin`.

## Docker
```bash
docker compose up -d --build        # data in the named volume "openmoral-data"
docker compose exec openmoral cat /data/admin-credentials.txt   # first start only
```

## Backups
Stop the service (or use SQLite's online backup) and copy `DATA_DIR` (`openmoral.db*`, `uploads/`, `avatars/`, and `ai-secret.key` if you use AI assist without `AI_SECRET_KEY`).

## AI assist
Optional and off by default; see [AI.md](AI.md). For nginx, disable proxy buffering so progress streams (`proxy_buffering off;`).
