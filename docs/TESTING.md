# Testing

## Unit / CI (no server needed)
```bash
npm ci
npm run build
npm run test:unit      # server/sanitize.js
npm run test:ai        # AI assist: units + real server against mock OpenAI-compatible and Anthropic endpoints (offline)
```

## End-to-end suites (Playwright, against a running instance)
The suites drive real browsers against a **running instance**. They never use your admin's workspace: `scripts/testenv.mjs` creates a synthetic owner (`*@example.invalid`) and removes it afterwards.

```bash
npx playwright install chromium            # once (or set PW_CHROME=/path/to/chrome)
export BASE=http://127.0.0.1:3041          # instance under test
export ADMIN_FILE=./data/admin-credentials.txt   # key=value file with email= and password=

node scripts/testenv.mjs setup /tmp/owner.txt
ADMIN_FILE=/tmp/owner.txt node scripts/e2e.mjs            # two clients, realtime, permissions
ADMIN_FILE=/tmp/owner.txt node scripts/e2e-features.mjs   # feature walk-through, exports
ADMIN_FILE=/tmp/owner.txt node scripts/e2e-extended.mjs   # security hardening, rich text, rooms, templates, mobile
ADMIN_FILE=/tmp/owner.txt node scripts/e2e-multiuser.mjs  # 8 concurrent browsers (RESTART=1 SERVICE_NAME=<systemd user unit> also restarts the service)
node scripts/e2e-persist.mjs prepare ; <restart the server> ; node scripts/e2e-persist.mjs verify
node scripts/testenv.mjs teardown                         # deletes all *@example.invalid accounts
```
AI assist against a real model (registers the provider through the admin UI, runs every AI function, removes the provider again; needs an admin test account):
```bash
node scripts/testenv.mjs setup /tmp/admin.txt --admin
ADMIN_FILE=/tmp/admin.txt AI_BASE_URL=http://<host>:11434/v1 AI_MODEL=<model> AI_EXTRA='{"reasoning_effort":"none"}' node scripts/e2e-ai.mjs
```
Without a model at hand, start `node scripts/ai-mock.mjs openai 3078` and use `AI_BASE_URL=http://127.0.0.1:3078/v1 AI_MODEL=mock-model`.

Further probes: `e2e-edit`, `e2e-misc`, `e2e-extended2` (needs `ADMIN2_FILE` for an admin-UI test), `e2e-laser` (two clients: menu, hold-H, mobile touch, fade, no object edits), `audit-crawl`, `perf`, `load-ws`.

Environment variables: `BASE` (instance URL), `ADMIN_FILE` (credentials file), `SHOTS`/`OUT` (screenshot directory, default `artifacts/`), `PW_CHROME`.
