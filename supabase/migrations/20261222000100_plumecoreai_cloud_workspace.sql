-- PlumeCoreAI cloud workspace tables.
-- This migration intentionally uses pca_* names and does not modify PlumeCore or TCS tables.

create table if not exists public.pca_projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  description text not null default '',
  repo_url text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists pca_projects_user_updated_idx on public.pca_projects(user_id, updated_at desc);

create table if not exists public.pca_threads (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.pca_projects(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null default '新的討論',
  status text not null default 'discussion' check (status in ('discussion','selected','in_progress','completed','archived')),
  executor_provider text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists pca_threads_user_updated_idx on public.pca_threads(user_id, updated_at desc);
create index if not exists pca_threads_project_updated_idx on public.pca_threads(project_id, updated_at desc);

create table if not exists public.pca_messages (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references public.pca_threads(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('user','agent','system')),
  speaker text not null default '',
  content text not null check (char_length(content) <= 30000),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists pca_messages_thread_created_idx on public.pca_messages(thread_id, created_at);

create table if not exists public.pca_change_requests (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references public.pca_threads(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  requester_provider text not null,
  target_provider text not null,
  summary text not null check (char_length(btrim(summary)) between 1 and 240),
  rationale text not null default '',
  proposed_change text not null default '',
  status text not null default 'pending' check (status in ('pending','accepted','rejected','resolved')),
  response text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists pca_change_requests_thread_created_idx on public.pca_change_requests(thread_id, created_at desc);

create table if not exists public.pca_usage (
  user_id uuid not null references auth.users(id) on delete cascade,
  usage_date date not null default (now() at time zone 'utc')::date,
  discussions integer not null default 0 check (discussions >= 0),
  model_calls integer not null default 0 check (model_calls >= 0),
  updated_at timestamptz not null default now(),
  primary key (user_id, usage_date)
);

alter table public.pca_projects enable row level security;
alter table public.pca_threads enable row level security;
alter table public.pca_messages enable row level security;
alter table public.pca_change_requests enable row level security;
alter table public.pca_usage enable row level security;

drop policy if exists "pca_projects_owner_all" on public.pca_projects;
create policy "pca_projects_owner_all" on public.pca_projects
for all to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

drop policy if exists "pca_threads_owner_all" on public.pca_threads;
create policy "pca_threads_owner_all" on public.pca_threads
for all to authenticated
using ((select auth.uid()) = user_id)
with check (
  (select auth.uid()) = user_id
  and exists (select 1 from public.pca_projects p where p.id = project_id and p.user_id = (select auth.uid()))
);

drop policy if exists "pca_messages_owner_select" on public.pca_messages;
create policy "pca_messages_owner_select" on public.pca_messages
for select to authenticated
using ((select auth.uid()) = user_id);

drop policy if exists "pca_messages_owner_insert" on public.pca_messages;
create policy "pca_messages_owner_insert" on public.pca_messages
for insert to authenticated
with check (
  (select auth.uid()) = user_id
  and exists (select 1 from public.pca_threads t where t.id = thread_id and t.user_id = (select auth.uid()))
);

drop policy if exists "pca_change_requests_owner_all" on public.pca_change_requests;
create policy "pca_change_requests_owner_all" on public.pca_change_requests
for all to authenticated
using ((select auth.uid()) = user_id)
with check (
  (select auth.uid()) = user_id
  and exists (select 1 from public.pca_threads t where t.id = thread_id and t.user_id = (select auth.uid()))
);

drop policy if exists "pca_usage_owner_select" on public.pca_usage;
create policy "pca_usage_owner_select" on public.pca_usage
for select to authenticated
using ((select auth.uid()) = user_id);

revoke all on public.pca_projects, public.pca_threads, public.pca_messages, public.pca_change_requests, public.pca_usage from anon;
grant select, insert, update, delete on public.pca_projects to authenticated;
grant select, insert, update, delete on public.pca_threads to authenticated;
grant select, insert on public.pca_messages to authenticated;
grant select, insert, update on public.pca_change_requests to authenticated;
grant select on public.pca_usage to authenticated;

create or replace function public.pca_consume_discussion(p_user_id uuid, p_daily_limit integer)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare v_count integer;
begin
  insert into public.pca_usage(user_id, usage_date, discussions, model_calls, updated_at)
  values (p_user_id, (now() at time zone 'utc')::date, 1, 6, now())
  on conflict (user_id, usage_date)
  do update set
    discussions = public.pca_usage.discussions + 1,
    model_calls = public.pca_usage.model_calls + 6,
    updated_at = now()
  where public.pca_usage.discussions < greatest(1, p_daily_limit)
  returning discussions into v_count;

  if v_count is null then raise exception 'DAILY_DISCUSSION_LIMIT'; end if;
  return v_count;
end;
$$;
revoke all on function public.pca_consume_discussion(uuid, integer) from public, anon, authenticated;
grant execute on function public.pca_consume_discussion(uuid, integer) to service_role;
