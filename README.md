# PlumeCoreAI

PlumeCoreAI is a local-first, browser-based multi-provider AI workspace. The browser is the interface; a small Node.js service on 127.0.0.1 keeps provider credentials off the frontend and connects to AI providers.

## Current milestone: 0.1 foundation

- Browser chat UI with streaming responses and conversation history stored in the browser.
- Multiple provider profiles: OpenAI, OpenRouter, DeepSeek, Groq, Anthropic, Google Gemini, Ollama, and custom OpenAI-compatible endpoints.
- Multiple API keys/profiles can be saved separately and selected per chat.
- Provider model discovery where supported, plus manual model IDs.
- Local encrypted credential vault outside the repository.
- Node.js built-in modules only; no frontend build step and no third-party runtime dependencies.
- Local server binds to 127.0.0.1 only.

## Requirements

- Node.js 20 or later.
- Internet access for cloud providers.
- Ollama running locally for local models.

## Start on Windows

1. Install Node.js 20+.
2. Double-click `start-windows.bat`.
3. Open http://127.0.0.1:4173 if the browser does not open automatically.
4. Open **設定 → AI 供應商**, add a provider profile and its API key, then test the connection.
5. Select the profile and model in the top bar and start chatting.

Or run from PowerShell in the repository root:

```powershell
node --version
npm start
```

## Credential storage

API keys are submitted to the local Node service and encrypted with AES-256-GCM before being written to the OS user's application-data directory:

- Windows: `%LOCALAPPDATA%\PlumeCoreAI\`
- macOS: `~/Library/Application Support/PlumeCoreAI/`
- Linux: `$XDG_CONFIG_HOME/PlumeCoreAI/` or `~/.config/PlumeCoreAI/`

The vault and encryption key are never stored in this repository. The local service binds to loopback only. This is local-device protection, not a substitute for a dedicated OS credential manager against malware already running as the same user.

Never commit API keys, `.env` files, or the local data folder.

## Supported API families

- OpenAI-compatible Chat Completions: OpenAI, OpenRouter, DeepSeek, Groq, and compatible endpoints.
- Anthropic Messages API.
- Google Gemini GenerateContent streaming API.
- Ollama local chat API.

Endpoint and authentication differences are handled by server-side adapters. The browser never receives stored API key values.

## Current limitations

This first milestone focuses on secure provider configuration and chat. Direct computer-file operations, browser search, downloads, multi-agent orchestration, and long-term server-side memory are planned later. File operations will be added behind explicit per-action permission and workspace boundaries.

## Development checks

```powershell
npm test
npm run check
```

## Project layout

```
public/       Browser UI
server/       Local HTTP server, encrypted settings, provider adapters
tests/        Node built-in tests
start-windows.bat
```
