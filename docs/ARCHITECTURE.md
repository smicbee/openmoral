# Architecture

OpenMoral is a single Node.js process plus a static React bundle.

```
browser (React 19, Zustand, Vite)  --HTTPS-->  reverse proxy  -->  node server/index.js
        \--- WebSocket /ws?mural=<id> ------------------------------^   |
                                                                       SQLite (node:sqlite) + files in DATA_DIR
```

## Server (`server/`)
- `index.js` – Express 5 REST API (`/api/...`), upload/avatar endpoints, static serving of `dist/`, WebSocket server (`ws`) for realtime boards.
- `db.js` – SQLite schema and helpers (`node:sqlite`, WAL mode). Database `openmoral.db`, uploads in `uploads/`, avatars in `avatars/`, all below `DATA_DIR`.
- `sanitize.js` – server-side validation of object fields and rich-text HTML (allow-list; covered by `scripts/unit-sanitize.mjs`).
- `templates.js` – built-in board templates.

## Client (`src/`)
- `pages/` – login/invite, dashboard (rooms, templates, trash, search), admin.
- `editor/` – canvas editor, toolbar, side panels, export (PNG, PDF, SVG, PPTX, HTML ZIP, CSV, JSON), `store.ts` (Zustand store and WebSocket client with reconnect and op queue).

## Realtime protocol
JSON messages over WebSocket: `join`, `snapshot`, `ops` (set/add/delete operations applied optimistically and broadcast), `presence`, `cursor`, `fx` (celebrate, laser, reactions, summon, follow), `timer`, `private`, `vote:*`, `comment:*`. The server authorises every operation against the user's role (owner, facilitator, member, viewer, visitor).

## Security model
- Local accounts, scrypt password hashes, HttpOnly SameSite cookie, session tokens stored only as hashes.
- Registration only through invitation links (no open sign-up).
- State-changing requests require a same-origin `Origin` and the `x-openmoral` header; WebSocket upgrades check `Origin` as well.
- Link sharing (view/edit) for visitors without an account; links can be disabled or regenerated.
- Object fields and uploads are validated on the server; the app serves with `nosniff` and `X-Frame-Options: SAMEORIGIN` (embeds use a dedicated read-only route).

## Configuration
Environment variables only, see [`.env.example`](../.env.example).
