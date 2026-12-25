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
2. Every configured provider independently proposes an approach (at least two providers are required).
3. The configured models review all proposals, identify unresolved disagreements, and vote for an execution model.
4. When a model finds a core issue unresolved, PlumeCoreAI opens a saved subdiscussion thread where the models debate it.
5. The selected model synthesizes the proposals, reviews, and subdiscussion into a direct answer for the user.
6. Users can continue any subdiscussion, and each reply is stored as a separate message.
7. PlumeCoreAI records the decision and any modification requests.

The cloud function enforces JWT authentication and checks a per-user daily discussion quota. The initial default is three discussions per user per UTC day. A base discussion uses up to three proposal calls, three review calls, and one final synthesis call (fewer when fewer providers are configured). An AI-created subdiscussion can add up to six more provider calls. Each user-requested continuation is charged as another discussion against the daily quota.

### Important current limitation

The current cloud milestone can read a bounded set of important files from a public GitHub repository (README, project manifests, and selected source files) and records the commit SHA used for analysis. Private repositories are not yet supported. It can discuss, review, create subdiscussions, and synthesize recommendations, but it still does **not** write project files, execute builds/tests, or automatically apply approved modifications. A future GitHub authorization and sandboxed execution layer is required for that.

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
