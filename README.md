# PlumeCoreAI

PlumeCoreAI is a discussion-driven AI project workspace. Its cloud website lets users sign in, create projects, and ask multiple AI providers to propose, review, and vote on a recommended execution model.

## Cloud website

- Website: https://kyle20130422-hash.github.io/PlumeCoreAI/
- Setup guide: [docs/CLOUD-SETUP.md](docs/CLOUD-SETUP.md)
- Cloud client: `index.html`, `cloud.js`, `cloud.css`, `cloud-config.js`
- Supabase Edge Function sources: `supabase/functions/plumecoreai/index.ts`, `supabase/functions/github-oauth/index.ts`
- Database migrations: `supabase/migrations/`

### Discussion flow

1. User signs in and creates a project.
2. Users choose 2–10 independent AI seats for each discussion. Every seat has its own provider and model selection; the same provider or exact model may be selected more than once.
3. Every successful seat proposes independently. The selected seats review all proposals, identify unresolved disagreements, and vote for an execution seat by its unique seat ID. A duplicate provider/model still counts as a separate seat and vote.
4. When a model finds a core issue unresolved, PlumeCoreAI opens a saved subdiscussion thread where the models debate it.
5. The selected model synthesizes the proposals, reviews, and subdiscussion into a direct answer for the user.
6. Users can continue any subdiscussion, and each reply is stored as a separate message.
7. PlumeCoreAI records the decision and any modification requests.

The cloud function enforces JWT authentication and checks a per-user daily discussion quota. The initial default is three discussions per user per UTC day. A base discussion can use up to 10 proposal calls, 10 review calls, and one final synthesis call (up to 21 calls before any subdiscussion). AI-created subdiscussions and user-requested continuations can add more calls. Provider rate limits, model availability, and API billing still apply independently to each selected seat. The browser stores the signed-in user’s participant-seat and model selections locally; provider API keys remain server-side.

### Important current limitation

The current cloud milestone can read a bounded set of important files from an authorized public or private GitHub repository (after the user connects and grants the PlumeCoreAI GitHub App access), including the README, project manifests, and selected source files; it records the commit SHA used for analysis. It can discuss, review, create subdiscussions, and synthesize recommendations, but it still does **not** write project files, execute builds/tests, or automatically apply approved modifications. A separate write-permission and sandboxed execution milestone is still required for that.

## Cloud security

- OpenAI, Gemini, and OpenRouter API keys belong in **Supabase Dashboard → Edge Functions → Secrets**.
- Never put model API keys in this public GitHub repository, HTML, JavaScript, prompts, or browser storage.
- `cloud-config.js` contains only the Tokyo Supabase project URL and browser-safe Publishable Key. Never put AI provider keys or Supabase Secret Keys in that file.
- Google OAuth Client ID and Client Secret are configured in Supabase Auth → Providers → Google, not in the public repository.
- Supabase tables use Row Level Security to isolate each user's projects, discussions, messages, subdiscussion branches, and requests.
- The Edge Function validates the signed-in user and applies a server-side usage limit.

## GitHub Pages deployment

1. In repository Settings → Pages, set the publishing source to **GitHub Actions**.
2. Follow [docs/CLOUD-SETUP.md](docs/CLOUD-SETUP.md) to configure Supabase.
3. Changes to the cloud client files on `main` trigger `.github/workflows/cloud-pages.yml`.

## Local browser workspace

The original local-first browser workspace remains available:

- Requires Node.js 20 or later.
- Start with `start-windows.bat` or `npm start`.
- Open http://127.0.0.1:4173.
- Manage local provider profiles in **AI 供應商與設定**.
- Local keys are encrypted in the current OS user's application-data folder and are not stored in the repository.

## Development checks

```powershell
npm run check
npm test
```


## Windows 本機 Ollama 執行端

PlumeCoreAI 另提供 Windows 本機橋接安裝程式，內含 Node.js 執行環境。安裝後會偵測本機 Ollama、列出已安裝模型，並讓雲端網站在每次提問時先取得本機模型的參考回答，再交由雲端 AI 討論。

安裝程式會在 GitHub Releases 的 Local Agent 預覽版本中提供。這個初期版本只做模型偵測與聊天，不執行 PowerShell/CMD，也不會任意存取或修改本機檔案。


## 原生 Windows 桌面版

PlumeCoreAI Desktop v0.7.1 以 Codex 式專案代理為首要目標，並新增原生多 AI 討論室及每個專案獨立的共用筆記本：可設定 2–10 個獨立 AI 席位，各自選擇供應商與模型，進行獨立提案、交叉審查、明確投票及主持決議；AI 也能按使用者設定自行建立討論串。桌面版使用 Electron 建立獨立 Windows 視窗，可選擇專案根目錄、分析專案結構、讀取程式碼、建立／修改檔案，以及在取得授權後執行建置與測試命令。3D 影片工坊預設使用低資源草稿品質，Blender 為可選裝模組。

- 開發啟動：`npm install` 後執行 `npm run desktop:dev`
- Windows 安裝檔：`npm run desktop:dist`
- 建置產物：`release/PlumeCoreAI-Desktop-0.2.0-Setup.exe`
- 使用者資料：Electron userData 資料夾中的 `data/plumecoreai-data.json`

檔案操作僅限使用者選擇的專案工作區。每次建立／修改檔案與執行專案命令都必須由使用者逐次允許；不提供任意 shell、命令管線或 PowerShell/CMD 腳本。Ollama 與模型權重需要另外安裝。
