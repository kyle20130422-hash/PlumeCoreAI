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

Each user can choose between two and ten participants per discussion, including repeated provider/model selections. The cloud function enforces JWT authentication and checks a per-user daily discussion quota. The initial default is three discussions per user per UTC day. A base discussion can use up to 10 proposal calls, 10 review calls, and one final synthesis call (up to 21 calls before any subdiscussion). AI-created subdiscussions and user-requested continuations can add more calls. Provider rate limits, model availability, and API billing still apply independently to each selected seat. The browser stores the signed-in user’s participant-seat and model selections locally; provider API keys remain server-side.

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
