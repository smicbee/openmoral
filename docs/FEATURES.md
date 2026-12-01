# Features

Status as of the December 2026 function audit. **Verified** means an automated, effect-based end-to-end test drives the
feature like a person (mouse, keyboard, touch, menus) and checks the result on the acting client, on a second live
client, after a reload and, where it applies, after undo/redo and for every role. See [TESTING.md](TESTING.md).

✅ verified · ⚠️ partial (limitations listed) · ❌ not included

| Area | Feature | Status | Test |
|---|---|---|---|
| Boards | Dashboard: Home, Recent, Starred, Rooms, Templates, Trash, search (Ctrl+K), thumbnails | ✅ | audit-dashboard |
| Boards | Create (blank / template), rename, star, copy (incl. images), copy link, move to room, trash, restore, delete permanently | ✅ | audit-dashboard |
| Boards | Workspaces, public and private rooms (members), room settings | ✅ | audit-dashboard |
| Accounts | Invitation-only registration, profile name, avatar, password change, login/logout | ✅ | audit-dashboard |
| Admin | Users (disable/enable, admin rights, delete), invitations (optionally bound to an e-mail) | ✅ | audit-dashboard, e2e-extended2 |
| Objects | Sticky notes: colours, shapes, border, font size, bold/italic/underline, alignment, text colour; Tab for the next note; paste text as note | ✅ | audit-objects |
| Objects | Rich text: bold, italic, underline, strikethrough, bulleted and numbered lists (also `* `, `- `, `1. ` on any line) | ✅ | audit-objects |
| Objects | Text (title, heading, paragraph, text box), 21 shapes with text, icons (Lucide), emoji stickers, tables | ✅ | audit-objects |
| Objects | Connectors (straight/elbow/curved, arrowheads at both ends, colour, width, dashed, label), lines, attached ends follow objects | ✅ | audit-objects |
| Objects | Areas (freeform, grid with snapping into cells), frameworks (2×2, columns, timeline, Venn); moving an area moves its content | ✅ | audit-objects |
| Objects | Freehand pen, highlighter, eraser | ✅ | audit-objects |
| Objects | Images and files: upload, drag & drop, paste, alt text, lightbox, download | ✅ | audit-objects |
| Objects | Mind maps (Tab child, Enter sibling, delete subtree, independent copies) | ✅ | audit-objects |
| Comments | Pins on canvas or objects, threads, replies, edit own messages, @mentions (autocomplete), resolve/reopen, delete, filters | ⚠️ | audit-objects — mentions are highlighted, nobody is notified |
| Editing | Select (click, Shift, marquee, Ctrl+A), move (drag, arrow keys), group, lock (enforced by the server), align/distribute, layers, copy/cut/paste/duplicate/Alt-drag (also between murals), delete, undo/redo | ✅ | audit-editing |
| Editing | Resize/rotate handles (Shift = 15°), auto-align guides (Ctrl overrides), snap to grid, find (text and colour) | ✅ | audit-editing |
| Editing | Large selections (hundreds of objects) | ✅ | audit-editing (600 objects) |
| Navigation | Zoom/pan (keys, zoom bar and menu, wheel zoom or pan, Space+drag, hand tool), minimap, fit all / selection / 100 % | ✅ | audit-editing |
| Navigation | Outline, presentation mode, touch pan and pinch zoom, mobile menu | ✅ | audit-facilitation, audit-dashboard |
| Facilitation | Timer (pause, +1 min, stop, time-up), voting sessions (types, area, limits, who ends, results page for everyone, votes on the mural, delete) | ✅ | audit-facilitation |
| Facilitation | Private mode, summon, follow, take control, laser pointer, celebrate, reactions (floating and on sticky notes) | ✅ | audit-facilitation, e2e-laser |
| Facilitation | Facilitator lock, hide cursors (own / for everyone), customize toolbar (also disables the hidden tools' shortcuts), outline hide & reveal | ✅ | audit-facilitation |
| Facilitation | Activity log with restore of deleted objects | ✅ | audit-facilitation |
| Realtime | Live objects, cursors, presence, comments, votes; reconnect with queued edits; persistence across restarts | ✅ | e2e-multiuser, e2e-persist |
| Sharing | Members by account e-mail with roles (viewer/member/facilitator/owner), role changes apply live | ✅ | audit-share-export |
| Sharing | Link access (off/view/edit), anonymous visitors, reset link, read-only iframe embed | ✅ | audit-share-export |
| Export | PNG, PDF, SVG, PowerPoint, HTML website (ZIP), sticky notes CSV, JSON backup, selection PNG — each file opened and its content checked | ✅ | audit-share-export |
| Import | JSON backup (`.openmoral.json`) into any mural | ✅ | audit-share-export |
| Import | Import from other whiteboard products | ❌ | |
| Templates | 15 built-in templates, publish a mural as workspace template, delete it | ✅ | audit-dashboard |
| Library | Content library: save a selection, insert into any mural, remove | ✅ | audit-share-export |
| AI assist (optional, off by default) | Ideas, more like these, cluster, summarize, mind-map expansion, flow chart, board, rewrite/shorten/fix/translate, sentiment, categories, action items – preview, accept/discard, one-step undo; OpenAI-compatible or Anthropic; see [AI.md](AI.md) | ✅ | e2e-ai (each action once against a real model), unit-ai |
| Voting | Export of voting results as a file | ❌ | the results page lists the ranking; sticky-note CSV export is available |
| Not included | Third-party integrations (Slack, Jira, …), GIF search, built-in AI provider, SSO/SCIM, billing, notifications by e-mail | ❌ | |

Emoji render with the operating system's emoji font; a system without one shows placeholder boxes.
