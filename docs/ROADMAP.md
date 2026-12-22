# PlumeCoreAI roadmap

## 0.1 — Multi-provider browser workspace (current)

- [x] Browser-based chat UI.
- [x] Local Node.js server.
- [x] Multiple saved connection profiles, including multiple keys per provider.
- [x] OpenAI-compatible, Anthropic, Gemini, and Ollama adapters.
- [x] Model discovery where supported and manual model IDs.
- [x] Streaming responses.
- [x] Browser-local conversation history.
- [x] AES-256-GCM encrypted local credential vault.
- [x] Localhost-only HTTP listener and same-origin checks.
- [x] Initial tests and GitHub Actions workflow.

## 0.2 — Workspace permissions and file tools

- [ ] User chooses one or more workspace folders.
- [ ] Show workspace tree and file metadata.
- [ ] Read text files with size and encoding limits.
- [ ] Preview proposed file changes as a diff.
- [ ] Create and modify files only after explicit confirmation.
- [ ] Back up overwritten files and provide undo.
- [ ] Reject path traversal and symlink escapes.
- [ ] Maintain action history.

## 0.3 — Web research and downloads

- [ ] Search provider abstraction.
- [ ] Source and date display for research results.
- [ ] Download to a chosen workspace folder.
- [ ] File type and size confirmation.
- [ ] Safe filename normalization and checksum logging.

## 0.4 — Multi-agent orchestration

- [ ] User-defined roles (planner, researcher, coder, reviewer).
- [ ] Choose a different connection profile for each role.
- [ ] Shared task plan with visible steps and status.
- [ ] Human approval before tool execution.
- [ ] Bounded retry budget and cost guardrails.
- [ ] Final review and task summary.

## 0.5 — Memory and projects

- [ ] Named projects and project-specific context.
- [ ] Conversation search and export.
- [ ] User-controlled memory notes.
- [ ] Clear memory and data-retention controls.

## 1.0 — Desktop packaging

- [ ] Windows installer and portable package.
- [ ] First-run setup wizard.
- [ ] Backup/restore of connection profiles without exposing plaintext keys.
- [ ] Versioned migrations and recovery.
- [ ] Security review and end-to-end acceptance tests.

## Non-goals for the first milestones

- No API key in browser code, localStorage, or Git.
- No unrestricted whole-disk access.
- No autonomous shell/PowerShell execution.
- No automatic deletion or overwrite without a review and explicit approval.
- No silent upload of local files to cloud models.
