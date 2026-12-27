# PlumeCoreAI Desktop

This is the native Windows desktop client, built with Electron. It is a real desktop window with a local Ollama connection, persistent chat history, long-term memory, screenshots, and permission-gated computer/file tools.

## Features in v0.1.0

- Native Windows desktop window (not a browser tab).
- Automatically discovers local Ollama models.
- Persistent chat history and explicit long-term memory stored under Electron userData.
- Screen capture attached to the conversation or requested by the model with confirmation.
- Permission prompts before app launching, mouse clicks, keyboard input, file reads/writes, and AI memory saves.
- Workspace-scoped file operations. The model cannot read or write outside the selected workspace.
- No arbitrary PowerShell/CMD tool is exposed to the model.

## Development

Requires Node.js 22.12 or later and an installed Ollama server.

- \`npm install\`
- \`npm run desktop:dev\`

## Build

- \`npm run desktop:dist\`

The Windows NSIS installer is created under \`release/\`. Ollama and its model weights are not bundled.

## Data

- Chat and memory database: Electron's userData folder, file \`data/plumecoreai-data.json\`.
- The default project workspace is \`Documents/PlumeCoreAI\`.
- Changing the workspace in settings changes the only directory the file tools can access.
