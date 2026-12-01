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

## Effect-based audit suites
These suites drive every function the way a person does – toolbar, menus, context menu, keyboard shortcuts, mouse
drags, touch – and then check the **result**, not just that some element exists: the object state on the acting client,
the same state on a second live client, the DOM, the state after a reload, undo/redo, the behaviour for every role, and
that nothing else changed. Every page also fails the run on JavaScript errors and on unexpected HTTP 4xx/5xx responses;
a step that throws leaves screenshots of all open pages (`fail-<suite>-<step>-<page>.png`).

| Suite | Covers |
|---|---|
| `e2e-audit-objects` | creating and formatting every object type via every path (tool + click, drag box, double-click, context menu, Ctrl+Alt shortcuts, paste, drag & drop), rich text and lists, connectors, areas and grid snapping, tables, drawing, images/files, mind maps, comments |
| `e2e-audit-editing` | selection, move, group, lock (also against forged ops), align/distribute, layers, clipboard (also between murals), delete, resize/rotate, snapping, find, zoom/pan/minimap, shortcuts inside text fields, 600-object selections |
| `e2e-audit-facilitation` | three clients (facilitator, member, viewer): rights, timer, a full voting session, private mode, summon, follow, take control, celebrate, reactions, facilitator lock, hidden cursors, outline/present, custom toolbar, users panel, activity restore |
| `e2e-audit-dashboard` | dashboard views and card actions, rooms, trash, search, workspaces, invitations, profile/avatar/password, login, templates, mural menu, help, admin, mobile 390×844 (drawer, tap to place, More menu, touch pan, pinch) |
| `e2e-audit-share-export` | invitations and live role changes, member limits, view/edit links and visitors, embed, every export opened and checked (PNG pixels, PDF, SVG text, CSV, JSON, HTML ZIP, PPTX slides/notes), JSON import, content library, images of copies |

```bash
node scripts/testenv.mjs setup /tmp/owner.txt
node scripts/testenv.mjs setup /tmp/admin2.txt --admin     # helper accounts outside the owner's workspace
for s in objects editing facilitation dashboard share-export; do
  OWNER_FILE=/tmp/owner.txt ADMIN2_FILE=/tmp/admin2.txt node scripts/e2e-audit-$s.mjs
done
node scripts/testenv.mjs teardown
```
Run the suites one after another: they share the synthetic owner. Results and failure screenshots go to `SHOTS` (default `artifacts/audit`).
`e2e-ai` with `AI_USE_EXISTING=1` calls the configured model once per AI action; the client-side discard check uses a canned answer.

Environment variables: `BASE` (instance URL), `ADMIN_FILE` (credentials file), `SHOTS`/`OUT` (screenshot directory, default `artifacts/`), `PW_CHROME`.
