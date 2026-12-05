-- PinSketch accounts (Phase 3, step 1): profiles, cloud progress, saved circuits.
-- Run once in Supabase → SQL Editor → New query → paste → Run. Safe to run again.
--
-- Rules enforced by the database (row level security), not by the website:
--   * every signed-in person can read and change only their own rows;
--   * visitors who are not signed in (the public key alone) can read nothing.
-- Classrooms and assignments come in a later file.

-- ---------------------------------------------------------------
-- profiles: one row per account, created automatically at sign-up
-- ---------------------------------------------------------------
create table if not exists public.profiles (
  id            uuid primary key references auth.users (id) on delete cascade,
  display_name  text not null default '' check (char_length(display_name) <= 60),
  role          text not null default 'student' check (role in ('student', 'teacher')),
  created_at    timestamptz not null default now()
);

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, display_name, role)
  values (
    new.id,
    left(trim(coalesce(
      nullif(new.raw_user_meta_data ->> 'display_name', ''),
      nullif(new.raw_user_meta_data ->> 'full_name', ''),
      nullif(new.raw_user_meta_data ->> 'name', ''),
      ''
    )), 60),
    case when new.raw_user_meta_data ->> 'role' = 'teacher' then 'teacher' else 'student' end
  )
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- accounts that existed before this file was run
insert into public.profiles (id) select id from auth.users on conflict (id) do nothing;

-- ---------------------------------------------------------------
-- progress: the same { lessonId: [done goal indexes] } the browser keeps
-- ---------------------------------------------------------------
create table if not exists public.progress (
  user_id     uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  goals       jsonb not null default '{}'::jsonb check (jsonb_typeof(goals) = 'object' and pg_column_size(goals) <= 20000),
  updated_at  timestamptz not null default now()
);

-- ---------------------------------------------------------------
-- circuits: circuits saved to the account ("My circuits")
-- ---------------------------------------------------------------
create table if not exists public.circuits (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title       text not null check (char_length(title) between 1 and 80),
  level       text not null check (level in ('beginner', 'advanced')),
  lesson      text check (char_length(lesson) <= 60),
  data        jsonb not null check (jsonb_typeof(data) = 'object' and pg_column_size(data) <= 300000),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists circuits_user_idx on public.circuits (user_id, updated_at desc);

-- at most 200 saved circuits per account
create or replace function public.circuits_limit()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (select count(*) from public.circuits where user_id = new.user_id) >= 200 then
    raise exception 'You can keep up to 200 circuits. Delete some old ones first.';
  end if;
  return new;
end $$;
drop trigger if exists circuits_limit on public.circuits;
create trigger circuits_limit before insert on public.circuits
  for each row execute function public.circuits_limit();

-- updated_at is set by the database, not the browser
create or replace function public.touch_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at = now(); return new; end $$;
drop trigger if exists progress_touch on public.progress;
create trigger progress_touch before insert or update on public.progress
  for each row execute function public.touch_updated_at();
drop trigger if exists circuits_touch on public.circuits;
create trigger circuits_touch before update on public.circuits
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------
-- access rules
-- ---------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.progress enable row level security;
alter table public.circuits enable row level security;

revoke all on public.profiles, public.progress, public.circuits from anon, authenticated;
grant select, update (display_name, role) on public.profiles to authenticated;
grant select, insert (user_id, goals), update (user_id, goals) on public.progress to authenticated;
grant select, delete, insert (user_id, title, level, lesson, data), update (title, data) on public.circuits to authenticated;

drop policy if exists "own profile: read" on public.profiles;
create policy "own profile: read" on public.profiles for select to authenticated
  using (id = (select auth.uid()));
drop policy if exists "own profile: change" on public.profiles;
create policy "own profile: change" on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

drop policy if exists "own progress: read" on public.progress;
create policy "own progress: read" on public.progress for select to authenticated
  using (user_id = (select auth.uid()));
drop policy if exists "own progress: add" on public.progress;
create policy "own progress: add" on public.progress for insert to authenticated
  with check (user_id = (select auth.uid()));
drop policy if exists "own progress: change" on public.progress;
create policy "own progress: change" on public.progress for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

drop policy if exists "own circuits: read" on public.circuits;
create policy "own circuits: read" on public.circuits for select to authenticated
  using (user_id = (select auth.uid()));
drop policy if exists "own circuits: add" on public.circuits;
create policy "own circuits: add" on public.circuits for insert to authenticated
  with check (user_id = (select auth.uid()));
drop policy if exists "own circuits: change" on public.circuits;
create policy "own circuits: change" on public.circuits for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists "own circuits: delete" on public.circuits;
create policy "own circuits: delete" on public.circuits for delete to authenticated
  using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------
-- "Delete my account": removes the login and, through the cascades,
-- the profile, progress and circuits
-- ---------------------------------------------------------------
create or replace function public.delete_my_account()
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  delete from auth.users where id = auth.uid();
end $$;
revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;

-- the trigger functions are not meant to be called through the API
revoke all on function public.handle_new_user() from public, anon, authenticated;
revoke all on function public.circuits_limit() from public, anon, authenticated;
revoke all on function public.touch_updated_at() from public, anon, authenticated;
