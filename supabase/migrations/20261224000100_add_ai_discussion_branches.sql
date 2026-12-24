create table if not exists public.pca_discussion_branches (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references public.pca_threads(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  parent_message_id uuid references public.pca_messages(id) on delete set null,
  title text not null,
  topic text not null,
  reason text not null default '',
  status text not null default 'open' check (status in ('open','resolved','reopened')),
  round_count integer not null default 0 check (round_count >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.pca_messages
  add column if not exists branch_id uuid
  references public.pca_discussion_branches(id) on delete set null;

create index if not exists pca_discussion_branches_thread_updated_idx
  on public.pca_discussion_branches(thread_id, updated_at desc);
create index if not exists pca_messages_branch_created_idx
  on public.pca_messages(branch_id, created_at asc);

alter table public.pca_discussion_branches enable row level security;

drop policy if exists pca_discussion_branches_owner_all on public.pca_discussion_branches;
create policy pca_discussion_branches_owner_all
on public.pca_discussion_branches
for all to authenticated
using (user_id = (select auth.uid()))
with check (
  user_id = (select auth.uid())
  and exists (
    select 1 from public.pca_threads t
    where t.id = pca_discussion_branches.thread_id
      and t.user_id = (select auth.uid())
  )
);
