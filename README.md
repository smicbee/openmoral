# OpenMoral

**Self-hosted, real-time collaborative whiteboard for workshops.** Sticky notes, shapes, connectors, drawing, templates, voting, timers and live cursors – on your own server, with your own data.

[![CI](https://github.com/smicbee/openmoral/actions/workflows/ci.yml/badge.svg)](https://github.com/smicbee/openmoral/actions/workflows/ci.yml)

![Dashboard](docs/screenshots/dashboard.png)
![Editor](docs/screenshots/editor.png)
![AI assist: clusters, translation, sentiment tags and a generated flow chart](docs/screenshots/ai-overview.png)

## Features
- Infinite canvas: sticky notes, text, shapes, icons, tables, areas, images, connectors, freehand drawing, mind maps
- Realtime collaboration over WebSockets: live objects, cursors, presence, comments
- Facilitation tools: timer, voting, private mode, summon, follow, laser pointer, reactions, outline & present mode
- 15 built-in templates (retrospective, kanban, business model canvas, SWOT, mind map, …) and publish-as-template
- Sharing with roles (owner, facilitator, member, viewer), invite links, view/edit link access for visitors, read-only embeds
- Export as PNG, PDF, SVG, PowerPoint, HTML website (ZIP), CSV and JSON backup
- Optional **AI assist** with your own model endpoint (any OpenAI-compatible API such as Ollama, LM Studio, vLLM, OpenRouter, OpenAI – or Anthropic): ideas, clustering, summaries, flow charts, rewriting, translation and more, always previewed and undoable – see [docs/AI.md](docs/AI.md)
- Single Node.js process, SQLite storage, no external services required

See [docs/FEATURES.md](docs/FEATURES.md) for the full matrix and [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the design.

## Quickstart
Requires Node.js ≥ 22.13.

```bash
git clone https://github.com/smicbee/openmoral.git && cd openmoral
npm ci
npm run build
ADMIN_EMAIL=you@example.org node --disable-warning=ExperimentalWarning server/index.js
```
Open <http://127.0.0.1:3041>. On the first start an admin account is created; its random password is written to `data/admin-credentials.txt` (mode 0600) unless you set `ADMIN_PASSWORD`. New users join via invitation links from the admin area.

Configuration is done with environment variables (`PORT`, `HOST`, `DATA_DIR`, `ADMIN_EMAIL`, …) – see [.env.example](.env.example).

## Deployment
systemd, Caddy/nginx reverse proxy and Docker examples: [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

```bash
docker compose up -d --build
```

## Tests
`npm run test:unit` runs without a server; Playwright end-to-end suites run against a running instance, see [docs/TESTING.md](docs/TESTING.md).

## License and notices
MIT – see [LICENSE](LICENSE). Icons by [Lucide](https://lucide.dev) (ISC), font Figtree (SIL OFL 1.1) via `@fontsource-variable/figtree`.

OpenMoral is an independent open-source project. It is not affiliated with, endorsed by or sponsored by any commercial whiteboard vendor. All product and company names mentioned anywhere are trademarks of their respective owners; the word “mural” is used only as a generic English term for a board.
