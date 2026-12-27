# PlumeCoreAI Desktop

PlumeCoreAI Desktop is a native Windows coding agent built around a Codex-style project workflow.

## Version 0.7.1

- **Project Notebook:** each selected project has its own persistent shared notebook. All discussion agents receive the current notes as context; agents may save only durable project facts, decisions and constraints using a dedicated note marker. Duplicate notes are ignored. Users can add, edit and delete notes in the notebook UI.
- **Multi-agent Discussion Room:** create persistent discussion threads with 2–10 independent AI seats. Each seat can use a different provider/model; the same saved connection or exact model may be selected more than once and still counts as a distinct seat. The workflow runs independent proposals, cross-review, explicit per-seat voting, and a moderator synthesis. The assistant can also start a thread through its `discussion_create_thread` tool when the user asks for multiple perspectives. Every start requires a native confirmation; a 10-seat thread can make up to 21 model calls and incur API charges. An active thread can be stopped; completed messages are retained.
- Manage OpenAI, OpenRouter, Google Gemini, Anthropic, Groq, Ollama and custom OpenAI-compatible profiles in the desktop app. API keys are encrypted locally with AES-256-GCM and are never included in discussion messages or returned to the renderer after saving.
- Select a project folder directly from the main window.
- Inspect the project tree while skipping common generated/dependency folders. Use bounded cross-file text search to locate symbols, references and configuration values before reading relevant files.
- Read UTF-8 source and configuration files inside the selected workspace.
- Create staged file proposals and make exact search/replace edits without immediately changing project files.
- Review each file in a dedicated panel with added and removed lines; accept or reject each proposal independently.
- Verify the original file hash before applying a proposal, create a backup before overwriting an existing file, and refuse to overwrite files changed since review.
- Propose file deletion for review; accepting a deletion creates a backup first, and the deleted file can be restored from the change history.
- Browse folders and preview UTF-8 text, image, video and audio files inside the selected project workspace; symlinks are shown but not opened.
- Run development, build and test commands from the selected workspace after explicit approval.
- Test whether the selected Ollama model actually emits tool calls before relying on it for file operations.
- Return tool results to Ollama with the required tool name, and retry project tasks once when a model only replies in chat without invoking project tools.
- Clearly report when no files were changed instead of presenting a text-only answer as completed work. A persistent Task Center records the task stage, progress, tool calls and affected files; unfinished tasks are marked interrupted when the app restarts.
- Every accepted file change displays its full target path in a native Windows confirmation dialog; every project command displays its exact command and working directory before execution.
- Workspace path checks canonicalize Windows short paths before checking workspace boundaries, while still blocking traversal and symlink escapes.
- Windows CI now stops immediately when any source check or test fails, so failed tests cannot be followed by a successful release.
- Ask the local model to create PNG images and animated WebM videos by translating natural-language briefs into constrained scene instructions; the model does not need native image or video generation capability. Models can use either native Ollama tool calls or the dedicated `[[PLUME_MEDIA_COMMAND]]` JSON text block, so the media renderer can still be used by text-only models that follow the command format. Supported elements include text, rectangles, circles, lines, polygons and Bézier vector paths, with keyframed position, scale, rotation, opacity and easing for video. Each media render requires native Windows approval, is restricted to the selected workspace, and refuses to overwrite an existing file. This is Canvas-based graphic rendering, not photorealistic diffusion generation.\n- Optional 3D Video Studio: users may choose any destination folder or drive root and separately install Blender 4.5.18 (Windows x64). Blender is not bundled with the NSIS installer and is never downloaded automatically. The installer obtains the official SHA-256 sidecar, verifies the downloaded archive, checks available disk space, rejects unsafe archive paths, and extracts the module into the user-selected folder. The module can be removed independently. AI scene instructions are restricted JSON; a built-in renderer creates supported meshes, text, materials, lights, camera moves and keyframe animation, then exports MP4 plus an editable `.blend` project. No AI-generated Python is executed. Draft rendering is the default and uses Blender Workbench solid shading for a faster preview (material colors and studio lighting, not full PBR): 854×480, 24 FPS, up to 120 frames, 30 objects and 2 fixed render threads. Standard and High presets use EEVEE (up to 1280×720 / 4 threads and 1920×1080 / 8 threads respectively). Draft mode reduces render work but cannot guarantee silent operation or low GPU load on every PC.\n- Persistent chat history, long-term memory, local Ollama model selection and optional desktop screenshot/computer tools remain available.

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

Text reads are limited to bounded UTF-8 files. Media preview supports common image formats (PNG, JPEG, GIF, WebP, BMP, AVIF, SVG), video formats (WebM, MP4, MOV and OGV) and common audio formats, subject to the codecs provided by Chromium. Media preview is capped at 20 MB for images/audio and 40 MB for video. Generated images are PNG; generated videos are WebM, up to 12 seconds at 1280×720 and 30 FPS. Image generation uses a bounded Canvas scene vocabulary and is intended for illustrations, diagrams, posters and motion graphics—not realistic photo synthesis. 3D animation uses the separately installed Blender module and can consume significant CPU/GPU time and disk space. File creation, modification and deletion are first staged as proposals. Review the diff and accept each file individually; acceptance triggers a native confirmation and creates a backup before writing or deleting. Rejected proposals never touch the project. Rollback verifies that the file has not changed since application. Deletions are limited to individual files; folders cannot be deleted. Every command also requires approval and runs with the selected project folder as its working directory. Commands are blocked while the selected workspace has pending changes, so tests are not run against unapplied drafts. Shell pipelines, command chaining and arbitrary PowerShell/CMD scripts are not exposed.

## Data

- Chat and memory database: Electron's userData folder, file `data/plumecoreai-data.json`.
- The default workspace is `Documents/PlumeCoreAI`.
- Changing the workspace changes the only root available to project file tools.
