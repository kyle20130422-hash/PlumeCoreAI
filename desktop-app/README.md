# PlumeCoreAI Desktop

PlumeCoreAI Desktop is a native Windows coding agent built around a Codex-style project workflow.

## Version 0.4.0

- Select a project folder directly from the main window.
- Inspect the project tree while skipping common generated/dependency folders.
- Read UTF-8 source and configuration files inside the selected workspace.
- Create staged file proposals and make exact search/replace edits without immediately changing project files.
- Review each file in a dedicated panel with added and removed lines; accept or reject each proposal independently.
- Verify the original file hash before applying a proposal, create a backup before overwriting an existing file, and refuse to overwrite files changed since review.
- Propose file deletion for review; accepting a deletion creates a backup first, and the deleted file can be restored from the change history.
- Browse folders and preview UTF-8 text files inside the selected project workspace; symlinks are shown but not opened.
- Run development, build and test commands from the selected workspace after explicit approval.
- Test whether the selected Ollama model actually emits tool calls before relying on it for file operations.
- Return tool results to Ollama with the required tool name, and retry project tasks once when a model only replies in chat without invoking project tools.
- Clearly report when no files were changed instead of presenting a text-only answer as completed work.
- Every accepted file change displays its full target path in a native Windows confirmation dialog; every project command displays its exact command and working directory before execution.
- Workspace path checks canonicalize Windows short paths before checking workspace boundaries, while still blocking traversal and symlink escapes.
- Windows CI now stops immediately when any source check or test fails, so failed tests cannot be followed by a successful release.
- Persistent chat history, long-term memory, local Ollama model selection and optional desktop screenshot/computer tools remain available.

## Development

Requires Node.js 22.12 or later and an installed Ollama server.

- `npm install`
- `npm run desktop:dev`
- `npm test`
- `npm run check`

## Build

- `npm run desktop:dist`

The Windows NSIS installer is created under `release/`. Ollama and its model weights are not bundled.

## Project workspace

Select the project root from the folder button in the main window or in Settings. The agent can only read and write files inside that folder. Relative paths are resolved from the selected root. An absolute path is accepted only when it remains inside the selected root.

File reads are limited to text files with bounded size. File creation, modification and deletion are first staged as proposals. Review the diff and accept each file individually; acceptance triggers a native confirmation and creates a backup before writing or deleting. Rejected proposals never touch the project. Rollback verifies that the file has not changed since application. Deletions are limited to individual files; folders cannot be deleted. Every command also requires approval and runs with the selected project folder as its working directory. Commands are blocked while the selected workspace has pending changes, so tests are not run against unapplied drafts. Shell pipelines, command chaining and arbitrary PowerShell/CMD scripts are not exposed.

## Data

- Chat and memory database: Electron's userData folder, file `data/plumecoreai-data.json`.
- The default workspace is `Documents/PlumeCoreAI`.
- Changing the workspace changes the only root available to project file tools.
