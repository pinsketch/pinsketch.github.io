-- PinSketch analytics table.
-- Run once in Supabase → SQL Editor → New query → paste → Run.
-- The website can only INSERT rows (with size limits). Nobody can read them with
-- the public key; you read them in the dashboard (Table Editor or SQL Editor).

create table if not exists public.events (
  id          bigint generated always as identity primary key,
  created_at  timestamptz not null default now(),
  session_id  text not null,
  event       text not null,
  page        text,
  lesson      text,
  data        jsonb not null default '{}'::jsonb
);

create index if not exists events_created_at_idx on public.events (created_at);
create index if not exists events_event_idx on public.events (event);

alter table public.events enable row level security;

revoke all on public.events from anon, authenticated;
grant insert (session_id, event, page, lesson, data) on public.events to anon;

drop policy if exists "website can insert small events" on public.events;
create policy "website can insert small events" on public.events
  for insert to anon
  with check (
    char_length(session_id) <= 40
    and char_length(event) <= 40
    and coalesce(char_length(page), 0) <= 100
    and coalesce(char_length(lesson), 0) <= 60
    and pg_column_size(data) <= 2000
  );

-- ---------------------------------------------------------------
-- Useful queries (run in the SQL Editor)
-- ---------------------------------------------------------------
-- Funnel for the last 30 days: how many sessions reached each step
-- select event, count(distinct session_id) as sessions
-- from events where created_at > now() - interval '30 days'
-- group by event order by sessions desc;
--
-- Most opened lessons
-- select lesson, count(*) from events where event = 'lesson_open' group by lesson order by 2 desc;
--
-- Phone vs computer visitors
-- select data->>'device' as device, count(distinct session_id) from events group by 1;
