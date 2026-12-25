# PlumeCoreAI

PlumeCoreAI is a discussion-driven AI project workspace. Its cloud website lets users sign in, create projects, and ask multiple AI providers to propose, review, and vote on a recommended execution model.

## Cloud website

- Website: https://kyle20130422-hash.github.io/PlumeCoreAI/
- Setup guide: [docs/CLOUD-SETUP.md](docs/CLOUD-SETUP.md)
- Cloud client: `index.html`, `cloud.js`, `cloud.css`, `cloud-config.js`
- Supabase Edge Function source: `supabase/functions/plumecoreai/index.ts`
- Database migrations: `supabase/migrations/`

### Discussion flow

1. User signs in and creates a project.
2. OpenAI, Gemini, and OpenRouter each propose an approach.
3. The configured models review all proposals, identify unresolved disagreements, and vote for an execution model.
4. When a model finds a core issue unresolved, PlumeCoreAI opens a saved subdiscussion thread where the models debate it for up to two rounds.
5. Users can open any subdiscussion and ask the models to revisit earlier conclusions; each reply is stored as a separate message.
6. PlumeCoreAI records the selected model and any modification requests.

The cloud function enforces JWT authentication and checks a per-user daily discussion quota. The initial default is three discussions per user per UTC day. A normal round uses up to six provider requests. When an AI requests a subdiscussion, that thread can add up to six more provider requests; each user-requested continuation is charged as another discussion against the daily quota.

### Important current limitation

The current cloud milestone can read a bounded set of important files from a public GitHub repository (README, project manifests, and selected source files) and records the commit SHA used for analysis. Private repositories are not yet supported. It can discuss, review, create subdiscussions, and synthesize recommendations, but it still does **not** write project files, execute builds/tests, or automatically apply approved modifications. A future GitHub authorization and sandboxed execution layer is required for that.

## Cloud security

- OpenAI, Gemini, and OpenRouter API keys belong in **Supabase Dashboard → Edge Functions → Secrets**.
- Never put model API keys in this public GitHub repository, HTML, JavaScript, prompts, or browser storage.
- `cloud-config.js` contains only the Tokyo Supabase project URL and browser-safe Publishable Key. Never put AI provider keys or Supabase Secret Keys in that file.
- Google OAuth Client ID and Client Secret are configured in Supabase Auth → Providers → Google, not in the public repository.
- Supabase tables use Row Level Security to isolate each user's projects, discussions, messages, and requests.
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
