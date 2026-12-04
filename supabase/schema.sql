-- Usual: one table holds every document (clients, visits, settings ...), one row each, per user.
-- Paste this whole file into Supabase > SQL Editor and press Run, once.

create table if not exists public.docs (
  user_id    uuid        not null default auth.uid() references auth.users(id) on delete cascade,
  col        text        not null,
  id         text        not null,
  data       jsonb       not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (user_id, col, id)
);

-- every user sees and changes only his own rows
alter table public.docs enable row level security;

drop policy if exists "own rows: read"   on public.docs;
drop policy if exists "own rows: insert" on public.docs;
drop policy if exists "own rows: update" on public.docs;
drop policy if exists "own rows: delete" on public.docs;
create policy "own rows: read"   on public.docs for select using (auth.uid() = user_id);
create policy "own rows: insert" on public.docs for insert with check (auth.uid() = user_id);
create policy "own rows: update" on public.docs for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "own rows: delete" on public.docs for delete using (auth.uid() = user_id);

create index if not exists docs_user_col on public.docs (user_id, col);

-- live updates between devices (phone and computer open at the same time)
alter table public.docs replica identity full;
do $$ begin
  alter publication supabase_realtime add table public.docs;
exception when duplicate_object then null; end $$;
