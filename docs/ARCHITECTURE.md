# PlumeCoreAI architecture (0.1)

## Runtime topology

```
Browser (127.0.0.1:4173)
  ├─ public/index.html
  ├─ public/styles.css
  └─ public/app.js
          │ same-origin HTTP / SSE
          ▼
Node.js local service (127.0.0.1:4173)
  ├─ server/index.mjs        HTTP routes, validation, loopback/origin guard
  ├─ server/store.mjs        profile metadata + encrypted credential vault
  ├─ server/catalog.mjs      provider presets and endpoint validation
  └─ server/providers.mjs    provider model discovery and streaming adapters
          │ HTTPS / local HTTP loopback
          ▼
OpenAI-compatible APIs / Anthropic / Gemini / Ollama
```

The browser never receives saved API key values. The local Node process reads keys from the encrypted vault and adds the provider-specific authentication header.

## Provider profile model

A profile is one connection, not just one provider. This permits multiple keys for the same provider.

Fields:
- `id`: random identifier.
- `provider`: provider adapter identifier.
- `label`: user-facing connection name.
- `baseUrl`: API base URL.
- `model`: currently selected model ID.
- `secret`: encrypted at rest; never returned by API routes.
- timestamps.

The browser receives only `hasKey`, never the key itself.

## Adapter families

| Provider | Protocol | Model discovery |
|---|---|---|
| OpenAI | OpenAI Chat Completions | `GET /models` |
| OpenRouter | OpenAI-compatible Chat Completions | `GET /models` |
| DeepSeek | OpenAI-compatible Chat Completions | `GET /models` |
| Groq | OpenAI-compatible Chat Completions | `GET /models` |
| Custom | OpenAI-compatible Chat Completions | `GET /models` |
| Anthropic | Messages API | `GET /v1/models` |
| Google Gemini | GenerateContent streaming | `GET /v1beta/models` |
| Ollama | `/api/chat` streaming NDJSON | `GET /api/tags` |

Model identifiers are data from the provider or manually entered by the user; they are not hardcoded into the app.

## Local security boundary

- Bind the server to `127.0.0.1`, never `0.0.0.0`.
- Validate Host and same-origin requests.
- Store the vault under the current OS user's application-data directory, outside the repo.
- Encrypt each saved secret with AES-256-GCM and a randomly generated local master key.
- Never log API keys or return them from profile list APIs.
- Remote provider endpoints require HTTPS. HTTP is allowed only for loopback endpoints such as Ollama.
- Do not implement arbitrary shell execution or unrestricted filesystem access as an early tool.

The current vault is local-device protection against accidental disclosure and casual file inspection. It is not a hardware-backed secret manager and cannot protect credentials from malware running as the same OS user.

## Chat flow

1. The browser sends the selected profile ID, model ID, and recent messages to `POST /api/chat`.
2. The server loads and decrypts the profile secret.
3. The provider adapter converts the common message format to the provider's request format.
4. Provider output is normalized to text deltas.
5. The server relays deltas as same-origin Server-Sent Events.
6. The browser appends tokens to the current assistant message.

## Future tool execution boundary

The next file-operation milestone should add:
- A workspace root chosen by the user.
- Canonical path resolution and traversal/symlink checks.
- Read-only tools first.
- Explicit per-operation confirmation for create, overwrite, rename, move, and delete.
- Backups and undo metadata for destructive edits.
- An append-only local action log.
- No shell command execution until a separate permission design is approved.
