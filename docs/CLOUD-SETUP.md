# PlumeCoreAI Cloud Workspace — Setup

This repository contains a static GitHub Pages client and Supabase Edge Functions for authenticated multi-AI discussions and GitHub App repository connections.

## What is already provisioned

The following resources have already been created in the dedicated Tokyo Supabase project `zoercctgkiixuxkjjxpq` (`ap-northeast-1`):

- Tables: `pca_projects`, `pca_threads`, `pca_messages`, `pca_change_requests`, `pca_usage`, `pca_discussion_branches`, `pca_github_connections`, and `pca_github_oauth_states`.
- GitHub connection records are encrypted and accessible only to `service_role`; OAuth states are one-use and short-lived.
- Subdiscussion branches have their own ownership policy; each message can be linked to a branch through `pca_messages.branch_id`.
- Row Level Security policies that scope user records to `auth.uid()`.
- Edge Functions: `plumecoreai` (JWT verification enabled) and `github-oauth` (JWT verification disabled for the OAuth callback, with manual user-JWT validation on all POST actions).
- Atomic daily discussion quota function: `pca_consume_discussion`.
- Default limit: 3 user-started discussions or subdiscussion continuations per user per UTC day.
- At least two configured AI providers are required; a missing third provider no longer blocks collaboration.

This is a dedicated PlumeCoreAI project. It does not reuse or modify the database tables in the older Supabase projects.

## Google sign-in setup

The cloud login screen uses Google as the primary sign-in method. First-time Google users are created automatically when new sign-ups are allowed in Supabase Auth. Password sign-in remains available for existing email/password accounts; new email/password registration is not shown in the site UI.

1. Open the [Google Auth Platform Clients page](https://console.cloud.google.com/auth/clients) and create an OAuth Client ID.
2. Choose **Web application**.
3. Add this under **Authorized JavaScript origins**:

```
https://kyle20130422-hash.github.io
```

4. Add this under **Authorized redirect URIs**:

```
https://zoercctgkiixuxkjjxpq.supabase.co/auth/v1/callback
```

5. Copy the OAuth **Client ID** and **Client Secret**.
6. Open [Supabase Authentication → Providers → Google](https://supabase.com/dashboard/project/zoercctgkiixuxkjjxpq/auth/providers?provider=Google), enable Google, paste the Client ID and Client Secret, and save.
7. In [Authentication → URL Configuration](https://supabase.com/dashboard/project/zoercctgkiixuxkjjxpq/auth/url-configuration), set the Site URL to:

```
https://kyle20130422-hash.github.io/PlumeCoreAI/
```

Add this Redirect URL:

```
https://kyle20130422-hash.github.io/PlumeCoreAI/**
```

For an initial private test, set the Google OAuth audience to **External** and add the intended test accounts as test users. Before opening sign-in to everyone, complete Google's publishing and branding requirements. The app passes the GitHub Pages URL as the OAuth redirect destination.

Google sign-in makes mass account creation less convenient, but it is not a complete bot defense. Consider enabling Supabase CAPTCHA and reviewing Auth rate limits before public launch. CAPTCHA setup also requires a provider site key, secret, and frontend token integration; do not enable the dashboard toggle before that integration is configured.

## 1. Add the public Supabase client key

Open the Supabase Dashboard for this project:

https://supabase.com/dashboard/project/zoercctgkiixuxkjjxpq

Go to **Project Settings → API Keys** and copy the **Publishable Key** (it usually begins with `sb_publishable_`). This key is intended for a browser client; it is not an AI provider key and does not grant privileged database access by itself.

`cloud-config.js` has already been updated to this Tokyo project URL and its browser-safe Publishable Key. Do not replace it with a Supabase Secret Key, service-role key, OpenAI key, Gemini key, or OpenRouter key.

## 2. Add the platform AI keys to Supabase

In the same project dashboard, open **Edge Functions → Secrets**. Add these three secrets, using the exact names:

| Secret name | Value |
|---|---|
| `OPENAI_API_KEY` | Your OpenAI API Platform key |
| `GEMINI_API_KEY` | Your Google Gemini API key |
| `OPENROUTER_API_KEY` | Your OpenRouter API key |

Optional model and quota settings:

| Secret name | Default used by the function |
|---|---|
| `OPENAI_MODEL` | `gpt-4.1-mini` |
| `GEMINI_MODEL` | `gemini-2.5-flash` |
| `OPENROUTER_MODEL` | `openai/gpt-4.1-mini` |
| `PCA_DAILY_DISCUSSIONS` | `3` |
| `PCA_ALLOWED_ORIGINS` | `https://kyle20130422-hash.github.io,http://localhost:4173,http://127.0.0.1:4173,http://localhost:5500,http://127.0.0.1:5500` |

Use your provider dashboard to confirm that each key can access the chosen model. If you need a different model ID, add or update the matching `*_MODEL` secret. Do not paste the keys into GitHub, browser code, prompts, issues, or commit messages.

The Supabase Edge runtime already supplies the project's own `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` environment variables. Do not replace them with AI provider keys.

## 3. Configure email sign-in redirect URLs

In Supabase Dashboard, open **Authentication → URL Configuration**.

Set the Site URL to:

```
https://kyle20130422-hash.github.io/PlumeCoreAI/
```

Add this Redirect URL:

```
https://kyle20130422-hash.github.io/PlumeCoreAI/**
```

Ensure the Email provider is enabled. For a public production launch, configure a verified SMTP sender rather than relying on the default test email sender and its limits.

## 4. Enable GitHub Pages deployment

In GitHub, open this repository's **Settings → Pages**. Under **Build and deployment → Source**, choose **GitHub Actions**.

The workflow at `.github/workflows/cloud-pages.yml` deploys the four static client files whenever one of them changes on `main`. It does not publish server source, migrations, or the local app's files.

The website URL is:

https://kyle20130422-hash.github.io/PlumeCoreAI/


## GitHub App connection

PlumeCoreAI uses a GitHub App rather than asking users to paste a Personal Access Token. Each user installs the app only on the account or repositories they choose. The app currently requests repository **Contents: Read-only** permission plus GitHub's required **Metadata: Read-only** permission. This phase can read authorized public and private repositories; it does not write commits or create pull requests yet.

### Register the GitHub App

1. Open [GitHub Developer Settings → GitHub Apps](https://github.com/settings/apps) and choose **New GitHub App**.
2. Set the app name to `PlumeCoreAI` (or another available name). Set the Homepage URL to `https://kyle20130422-hash.github.io/PlumeCoreAI/`.
3. Set the **Setup URL** to `https://kyle20130422-hash.github.io/PlumeCoreAI/`. After an account owner installs the app and selects repositories, GitHub returns the browser to this page with an `installation_id`; PlumeCoreAI then begins the user authorization flow.
4. Set the **Callback URL** to:

   `https://zoercctgkiixuxkjjxpq.supabase.co/functions/v1/github-oauth`

5. Leave **Request user authorization (OAuth) during installation** disabled. PlumeCoreAI starts authorization after the installation redirect so it can bind the installation to the currently signed-in PlumeCoreAI user. The web OAuth flow uses one-time state and PKCE (S256); the PKCE verifier is encrypted server-side until the callback completes.
6. Enable expiring user access tokens. Do not enable Device Flow for this website flow.
7. Under **Repository permissions**, set **Contents: Read-only** and **Metadata: Read-only** (required by GitHub).
8. Under **Where can this GitHub App be installed?**, choose **Any account** if other PlumeCoreAI users should connect their own personal or organization repositories.
9. Save the app. Copy its **Client ID**, create a **Client Secret**, and note the app slug from its public URL (the segment after `github.com/apps/`).

### Add the GitHub App secrets in Supabase

Open [Supabase Edge Functions → Secrets](https://supabase.com/dashboard/project/zoercctgkiixuxkjjxpq/functions/secrets) and add these exact names:

| Secret name | Value |
|---|---|
| `GITHUB_APP_CLIENT_ID` | GitHub App Client ID |
| `GITHUB_APP_CLIENT_SECRET` | GitHub App Client Secret |
| `GITHUB_APP_SLUG` | App slug from the GitHub App public URL |

The Client Secret is used only server-side for OAuth token exchange, refresh, and deriving the encryption key for saved tokens. GitHub access and refresh tokens are encrypted before they are stored in Supabase; neither token is returned to the browser. Never add these values to GitHub, `cloud-config.js`, or browser storage.

After saving the secrets, open PlumeCoreAI → **GitHub 連線** → **安裝／連結 PlumeCoreAI GitHub App**. Choose the account and only the repositories you want the app to access. When GitHub returns to PlumeCoreAI, authorize the app. Then open **專案設定** and select the connected account and repository.

GitHub App user access tokens expire after eight hours by default and their refresh tokens expire after six months. The backend refreshes expiring tokens server-side. If a user revokes the app or the refresh token expires, they must reconnect. Rotating the GitHub App Client Secret invalidates PlumeCoreAI's ability to decrypt existing saved tokens; users must reconnect after such a rotation.

## 5. Current feature boundary

The current cloud milestone supports:

- Google sign-in for new accounts; existing email/password accounts can still sign in.
- User-isolated project and discussion records, with editable project name, description, and GitHub repository binding.
- Independent proposals and cross-review from at least two configured providers: OpenAI, Gemini, and OpenRouter.
- AI-created subdiscussion branches, saved branch history, follow-up prompts, and a synthesized user-facing answer.
- GitHub App connection with one-time OAuth state, encrypted expiring user tokens, per-installation repository selection, and bounded read-only analysis of authorized public or private repositories, including a recorded commit SHA.
- A model selector that loads each provider's available model IDs; selection is stored in the user's browser.
- AI-generated modification requests, with user approve/reject controls.
- A default limit of three user-started rounds per user per UTC day.

This milestone is a **discussion and repository-analysis workspace**, not yet an autonomous code editor. For connected installations, selected authorized repositories can be read (including private repositories); unconnected public URLs remain readable without authorization. Selected key files and the commit SHA are recorded in the discussion. The function does not modify files or push commits. Approving a modification request records approval; it does not apply a code patch. Sandboxed project import, repository permissions, diff review, code execution, and automatic patch application remain later milestones.

A base discussion uses up to three proposal calls, three review calls, and one final synthesis call (fewer when fewer providers are configured). An AI-created subdiscussion adds up to six calls, and each user follow-up adds more calls. A failed provider call may reduce the number of available proposals or reviews. Model selections are browser-local and are not synced across devices. Usage quotas and provider account spending limits should be reviewed before opening the service publicly.

## 6. Local legacy mode

The earlier local browser workspace remains available under `public/` and the local Node.js server. It still listens on `127.0.0.1` and stores its own provider profiles in the local OS application-data directory. It is separate from the new cloud website.
