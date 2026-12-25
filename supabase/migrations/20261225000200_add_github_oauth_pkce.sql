alter table public.pca_github_oauth_states
  add column if not exists code_verifier_ciphertext text;
