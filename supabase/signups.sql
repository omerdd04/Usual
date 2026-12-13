-- Usual: NFC sign-up page (join.html). Clients fill a form; each row is kept as the consent record.
-- Paste this whole file into Supabase > SQL Editor and press Run, once.

create table if not exists public.signups (
  id             uuid        primary key default gen_random_uuid(),
  owner          uuid        not null references auth.users(id) on delete cascade,
  created_at     timestamptz not null default now(),
  full_name      text        not null check (char_length(full_name) between 2 and 60),
  phone          text        not null check (phone ~ '^9725[0-9]{8}$'),
  weeks          smallint    check (weeks between 1 and 12),
  consent_terms  boolean     not null check (consent_terms),
  consent_msgs   boolean     not null default false,
  terms_version  text        not null check (char_length(terms_version) <= 20),
  user_agent     text        check (char_length(user_agent) <= 300),
  handled        boolean     not null default false
);

alter table public.signups enable row level security;

-- anyone with the link can add a sign-up (nothing else); only the business owner reads and manages his own
revoke all on public.signups from anon;
grant insert on public.signups to anon, authenticated;
grant select, update, delete on public.signups to authenticated;

drop policy if exists "sign up"        on public.signups;
drop policy if exists "owner: read"    on public.signups;
drop policy if exists "owner: update"  on public.signups;
drop policy if exists "owner: delete"  on public.signups;
create policy "sign up"       on public.signups for insert to anon, authenticated with check (handled = false);
create policy "owner: read"   on public.signups for select to authenticated using (auth.uid() = owner);
create policy "owner: update" on public.signups for update to authenticated using (auth.uid() = owner) with check (auth.uid() = owner);
create policy "owner: delete" on public.signups for delete to authenticated using (auth.uid() = owner);

create index if not exists signups_owner on public.signups (owner, handled);
