-- Schema for the Kotokomanda task history and agent results.
create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  input text not null check (char_length(input) between 1 and 12000),
  status text not null default 'queued' check (status in ('queued','processing','completed','failed')),
  selected_agent text,
  result text,
  routing_reason text,
  error_message text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.agent_runs (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  agent_key text not null,
  agent_name text not null,
  output text not null,
  created_at timestamptz not null default now()
);

create table public.audit_reviews (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  auditor_key text not null,
  auditor_name text not null,
  review text not null,
  created_at timestamptz not null default now()
);

create index tasks_user_created_idx on public.tasks(user_id, created_at desc);
create index agent_runs_task_idx on public.agent_runs(task_id, created_at);
create index audit_reviews_task_idx on public.audit_reviews(task_id, created_at);

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger tasks_set_updated_at
before update on public.tasks
for each row execute function public.set_updated_at();

alter table public.tasks enable row level security;
alter table public.agent_runs enable row level security;
alter table public.audit_reviews enable row level security;

create policy "Users can read their own tasks"
on public.tasks for select to authenticated
using ((select auth.uid()) = user_id);

create policy "Users can insert their own tasks"
on public.tasks for insert to authenticated
with check ((select auth.uid()) = user_id);

create policy "Users can update their own tasks"
on public.tasks for update to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

create policy "Users can delete their own tasks"
on public.tasks for delete to authenticated
using ((select auth.uid()) = user_id);

create policy "Users can read their own agent runs"
on public.agent_runs for select to authenticated
using ((select auth.uid()) = user_id);

create policy "Users can read their own audit reviews"
on public.audit_reviews for select to authenticated
using ((select auth.uid()) = user_id);

grant select, insert, update, delete on public.tasks to authenticated;
grant select on public.agent_runs to authenticated;
grant select on public.audit_reviews to authenticated;