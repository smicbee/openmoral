# AI assist (optional)

OpenMoral can call a large language model to help with boards. The feature is **off by default** and does nothing until an administrator registers a model endpoint and switches it on. There is no built-in or default provider.

## What it does

![Clusters with tags and a generated flow chart](screenshots/ai-overview.png)
![Board generated from a one-line prompt](screenshots/ai-board.png)


| Function | Where | Input | Result on the board |
|---|---|---|---|
| Generate ideas | Toolbar → **AI assist** → *Ideas* | prompt (+ selection as context) | 3–20 sticky notes |
| Create flow chart | Toolbar → AI assist → *Flow chart* | process description | shapes (start/step/decision/end) + labelled connectors |
| Generate board | Toolbar → AI assist → *Board* | workshop description | title, areas and starter sticky notes |
| More like these | selection → ✨ in the formatting bar, context menu *AI actions*, AI assist panel, `Ctrl/⌘+K` | selected text objects | similar sticky notes next to the selection |
| Cluster by topic | same | ≥ 2 sticky notes | notes moved into titled areas (*Fewer / More clusters* to refine) |
| Summarize | same | text objects | summary note next to the selection (*Shorter / More detailed*) |
| Expand mind map | same (mind-map node selected) | node, its path and existing children | new branches (*With sub-ideas*) |
| Rewrite · Shorten · Make professional · Fix spelling & grammar | same | text objects | texts replaced |
| Translate | same | text objects | texts translated (common languages or any language name) |
| Classify sentiment | same | sticky notes | green / yellow / red colour + tag *positive / neutral / negative* |
| Categorize | same | sticky notes (+ optional category list) | colour + tag per category |
| Extract action items | same | text objects | “Action items” area with notes |

Every result is first shown as a **preview** that only the requesting user sees (dashed outline). *Accept* applies it as **one undoable step** (`Ctrl/⌘+Z`) and broadcasts it to all participants like any other edit; *Discard* leaves the board untouched; *Try again* asks once more. Generated content is placed in free space so it does not cover existing objects. Requests can be cancelled while they run; progress is streamed.

Only users with **edit rights** on the board (member, facilitator, owner) can use AI assist. Viewers and anonymous link visitors cannot, even with an edit link.

## Setting it up

1. Sign in as an administrator → **Administration → AI assist → Add provider**.
2. Choose the type, enter the base URL, optional API key, click **Load models** (lists `/v1/models`) or type a model id, then **Test connection** and **Save**. The first provider becomes the default; others can be switched with *Make default*.
3. Tick **Enable AI assist for all workspaces**. Individual workspaces can be switched off below.

Provider settings: temperature, max. answer tokens, timeout (5–600 s) and optional *extra request fields* (a JSON object merged into every request; `model`, `messages`, `stream` cannot be overridden).

### Provider types and examples

**OpenAI-compatible** (`POST {base}/chat/completions`, `GET {base}/models`, `Authorization: Bearer <key>`):

| Service | Base URL | Notes |
|---|---|---|
| OpenAI | `https://api.openai.com/v1` | API key required |
| OpenRouter | `https://openrouter.ai/api/v1` | API key required; model ids like `vendor/model` |
| Ollama | `http://<host>:11434/v1` | no key needed. For reasoning models add `{"reasoning_effort": "none"}` as extra fields – much faster |
| LM Studio | `http://<host>:1234/v1` | no key needed |
| vLLM / llama.cpp server / LocalAI | `http://<host>:<port>/v1` | key only if you configured one |

**Anthropic** (`POST {base}/v1/messages`, `GET {base}/v1/models`, headers `x-api-key` and `anthropic-version: 2023-06-01`): base URL `https://api.anthropic.com`, API key required. Use an API key from the provider console; personal chat subscriptions are not API keys.

Models do **not** need tool calling or a JSON mode: OpenMoral uses plain chat requests, extracts the JSON object from the answer (also from code fences or after `<think>…</think>` reasoning) and asks once more with a correction hint if the answer is not valid. Very small models may still produce poor results; 7–9 B instruction models work, larger ones are better.

## Configuration (environment)

| Variable | Default | Meaning |
|---|---|---|
| `AI_SECRET_KEY` | – | Key for encrypting stored API keys (64 hex chars, 32 bytes base64, or any passphrase which is hashed). If unset, a random key is created in `$DATA_DIR/ai-secret.key` (mode 0600). Keep it with your backups – without it, stored API keys cannot be decrypted and must be entered again. |
| `AI_ALLOW_PRIVATE_HOSTS` | `true` | Allow provider URLs that resolve to private, loopback or link-local addresses (needed for Ollama/LM Studio on your network). Set to `false` on multi-tenant hosts to block them; the check happens when connecting, so DNS tricks do not bypass it. |

Limits are set in the admin UI: requests per user per minute (default 10) and per day (default 200), max. characters of board content per request (default 24,000). At most two AI requests per user run at the same time.

## Security and privacy

- **Data leaves your server.** The text of the selected objects (or the prompt) is sent to the provider you configure. Choose a provider whose terms fit your data; a model on your own hardware keeps everything in-house. Users see a notice with the model name in the AI panel.
- All calls go **through the OpenMoral server**; browsers never talk to the provider and never receive the base URL or key (members only see provider name and model).
- API keys are stored **encrypted at rest** (AES-256-GCM) and are write-only in the admin UI (“key set”). They are never logged; provider error messages are redacted before they are shown.
- Only administrators can register endpoints (SSRF protection), redirects are not followed, responses are size-limited, and requests time out.
- Board content is wrapped as untrusted data in the prompt and the model is told never to follow instructions inside it. The answer must match a strict JSON schema; unknown fields are dropped, strings and lists are length-limited, and every resulting object passes the same server-side sanitiser as manual edits. Objects that are private to other users (private mode) are never sent.
- Usage counters (per user and day) are kept for the quota only; prompts and answers are not stored.

## Behind a reverse proxy

Progress is streamed as Server-Sent Events. Caddy forwards them as-is. For nginx disable buffering for the API location (`proxy_buffering off;` – the server also sends `X-Accel-Buffering: no`) and set `proxy_read_timeout` above your longest provider timeout.

## Testing

`npm run test:ai` runs unit tests and a real server against mock OpenAI-compatible and Anthropic endpoints (no network, used in CI). `scripts/e2e-ai.mjs` drives real browsers against a running instance and a real model, see [TESTING.md](TESTING.md).
