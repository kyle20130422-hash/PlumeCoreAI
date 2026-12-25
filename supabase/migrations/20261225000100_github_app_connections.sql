alter table public.pca_projects
  add column if not exists github_installation_id bigint,
  add column if not exists github_repo_id bigint,
  add column if not exists github_default_branch text not null default '';

create table if not exists public.pca_github_connections (
  user_id uuid not null references auth.users(id) on delete cascade,
  installation_id bigint not null,
  github_user_id bigint not null,
  github_login text not null,
  access_token_ciphertext text not null,
  refresh_token_ciphertext text not null default '',
  access_expires_at timestamptz,
  refresh_expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, installation_id)
);

create table if not exists public.pca_github_oauth_states (
  state_hash text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  installation_id bigint not null,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists pca_github_oauth_states_expires_idx
  on public.pca_github_oauth_states(expires_at);

alter table public.pca_github_connections enable row level security;
alter table public.pca_github_oauth_states enable row level security;

revoke all on table public.pca_github_connections from anon, authenticated;
revoke all on table public.pca_github_oauth_states from anon, authenticated;
grant all on table public.pca_github_connections to service_role;
grant all on table public.pca_github_oauth_states to service_role;

comment on table public.pca_github_connections is
  'Encrypted GitHub App user tokens, accessible only to server-side service_role.';
comment on table public.pca_github_oauth_states is
  'Short-lived, one-use GitHub App OAuth state values; service_role only.';
