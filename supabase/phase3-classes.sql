-- PinSketch classrooms (Phase 3, steps 2-4): classes with join codes, assignments, submissions.
-- Run once in Supabase → SQL Editor → New query → paste → Run, after phase3.sql. Safe to run again.
--
-- Who sees what (enforced by the database):
--   * a teacher sees their own classes, the students in them (name only), those students'
--     lesson progress, and the work handed in for their assignments;
--   * a student sees the classes they joined, the teacher's name and the class assignments,
--     and only their own submissions. Students never see each other.
--   * only accounts marked "teacher" can create classes; students join with a code.

-- ---------------------------------------------------------------
-- tables
-- ---------------------------------------------------------------
create table if not exists public.classes (
  id            uuid primary key default gen_random_uuid(),
  teacher_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name          text not null check (char_length(trim(name)) between 1 and 80),
  code          text not null unique,
  joining_open  boolean not null default true,
  archived      boolean not null default false,
  created_at    timestamptz not null default now()
);
create index if not exists classes_teacher_idx on public.classes (teacher_id);

create table if not exists public.class_members (
  class_id    uuid not null references public.classes (id) on delete cascade,
  student_id  uuid not null references auth.users (id) on delete cascade,
  joined_at   timestamptz not null default now(),
  primary key (class_id, student_id)
);
create index if not exists class_members_student_idx on public.class_members (student_id);

create table if not exists public.assignments (
  id          uuid primary key default gen_random_uuid(),
  class_id    uuid not null references public.classes (id) on delete cascade,
  lesson      text not null check (char_length(lesson) between 1 and 60),
  note        text not null default '' check (char_length(note) <= 500),
  due_at      timestamptz,
  created_at  timestamptz not null default now(),
  unique (class_id, lesson)
);
create index if not exists assignments_class_idx on public.assignments (class_id);

create table if not exists public.submissions (
  assignment_id  uuid not null references public.assignments (id) on delete cascade,
  student_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  goals_done     int not null default 0 check (goals_done between 0 and 50),
  goals_total    int not null default 0 check (goals_total between 0 and 50),
  complete       boolean not null default false,
  circuit        jsonb check (circuit is null or (jsonb_typeof(circuit) = 'object' and pg_column_size(circuit) <= 300000)),
  completed_at   timestamptz,       -- set by the database the first time it is complete
  has_circuit    boolean generated always as (circuit is not null) stored,
  updated_at     timestamptz not null default now(),
  primary key (assignment_id, student_id)
);

-- ---------------------------------------------------------------
-- helpers (security definer, so access rules can use them without loops)
-- ---------------------------------------------------------------
create or replace function public.is_teacher()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'teacher');
$$;
create or replace function public.teaches_class(cid uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.classes where id = cid and teacher_id = auth.uid());
$$;
create or replace function public.in_class(cid uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.class_members where class_id = cid and student_id = auth.uid());
$$;
create or replace function public.teaches_student(sid uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.class_members m join public.classes c on c.id = m.class_id
                 where m.student_id = sid and c.teacher_id = auth.uid());
$$;
create or replace function public.is_my_teacher(tid uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.classes c join public.class_members m on m.class_id = c.id
                 where c.teacher_id = tid and m.student_id = auth.uid());
$$;
create or replace function public.assignment_class(aid uuid)
returns uuid language sql stable security definer set search_path = '' as $$
  select class_id from public.assignments where id = aid;
$$;

-- join codes: 6 letters and digits that cannot be mixed up (no 0/O, 1/I/L)
create or replace function public.new_class_code()
returns text language plpgsql volatile security definer set search_path = '' as $$
declare
  abc constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  c text;
begin
  loop
    c := '';
    for i in 1..6 loop c := c || substr(abc, 1 + floor(random() * length(abc))::int, 1); end loop;
    exit when not exists (select 1 from public.classes where code = c);
  end loop;
  return c;
end $$;
alter table public.classes alter column code set default public.new_class_code();

-- ---------------------------------------------------------------
-- actions that need more than a plain insert
-- ---------------------------------------------------------------
-- wrong join codes are counted, so codes cannot be guessed by trying many (10 wrong per hour per account)
create table if not exists public.join_attempts (
  user_id  uuid not null references auth.users (id) on delete cascade,
  at       timestamptz not null default now()
);
create index if not exists join_attempts_idx on public.join_attempts (user_id, at);
alter table public.join_attempts enable row level security;
revoke all on public.join_attempts from anon, authenticated;

-- a student joins with a code (they cannot read classes they are not in, so this looks it up for them).
-- A wrong code returns no row instead of an error, so that the attempt stays counted.
create or replace function public.join_class(join_code text)
returns table (id uuid, name text) language plpgsql security definer set search_path = '' as $$
declare k public.classes; c text;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  delete from public.join_attempts a where a.user_id = auth.uid() and a.at < now() - interval '1 day';
  if (select count(*) from public.join_attempts a where a.user_id = auth.uid() and a.at > now() - interval '1 hour') >= 10 then
    raise exception 'Too many wrong codes. Wait an hour, then check the code with your teacher.';
  end if;
  c := upper(regexp_replace(coalesce(join_code, ''), '[^A-Za-z0-9]', '', 'g'));
  select * into k from public.classes cl where cl.code = c;
  if k.id is null or k.archived then
    insert into public.join_attempts (user_id) values (auth.uid());
    return;
  end if;
  if k.teacher_id = auth.uid() then raise exception 'This is your own class.'; end if;
  if not k.joining_open and not exists (select 1 from public.class_members m where m.class_id = k.id and m.student_id = auth.uid()) then
    raise exception 'This class is not taking new students. Ask your teacher to open joining.';
  end if;
  if (select count(*) from public.class_members m where m.student_id = auth.uid()) >= 20 then
    raise exception 'You are in 20 classes already. Leave an old one first.';
  end if;
  if (select count(*) from public.class_members m where m.class_id = k.id) >= 300 then
    raise exception 'This class is full (300 students).';
  end if;
  insert into public.class_members (class_id, student_id) values (k.id, auth.uid()) on conflict do nothing;
  return query select k.id, k.name;
end $$;

-- a teacher gives a class a fresh code (the old one stops working)
create or replace function public.renew_class_code(cid uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare c text;
begin
  if not public.teaches_class(cid) then raise exception 'Not your class'; end if;
  c := public.new_class_code();
  update public.classes set code = c where id = cid;
  return c;
end $$;

-- only teachers create classes, at most 50 each
create or replace function public.classes_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_teacher() then raise exception 'Only teacher accounts can create classes. Choose Teacher in your account.'; end if;
  if (select count(*) from public.classes where teacher_id = new.teacher_id) >= 50 then
    raise exception 'You can have up to 50 classes. Delete old ones first.';
  end if;
  return new;
end $$;
drop trigger if exists classes_guard on public.classes;
create trigger classes_guard before insert on public.classes
  for each row execute function public.classes_guard();

-- at most 200 assignments per class
create or replace function public.assignments_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (select count(*) from public.assignments where class_id = new.class_id) >= 200 then
    raise exception 'A class can have up to 200 assignments.';
  end if;
  return new;
end $$;
drop trigger if exists assignments_guard on public.assignments;
create trigger assignments_guard before insert on public.assignments
  for each row execute function public.assignments_guard();

-- submissions: the database stamps the times, so a student cannot back-date one
create or replace function public.submissions_stamp()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and (new.assignment_id <> old.assignment_id or new.student_id <> old.student_id) then
    raise exception 'A hand-in cannot be moved';
  end if;
  new.updated_at := now();
  if tg_op = 'UPDATE' then new.completed_at := old.completed_at; else new.completed_at := null; end if;
  if new.complete and new.completed_at is null then new.completed_at := now(); end if;
  return new;
end $$;
drop trigger if exists submissions_stamp on public.submissions;
create trigger submissions_stamp before insert or update on public.submissions
  for each row execute function public.submissions_stamp();

-- ---------------------------------------------------------------
-- access rules
-- ---------------------------------------------------------------
alter table public.classes enable row level security;
alter table public.class_members enable row level security;
alter table public.assignments enable row level security;
alter table public.submissions enable row level security;

revoke all on public.classes, public.class_members, public.assignments, public.submissions from anon, authenticated;
grant select, delete, insert (name, teacher_id), update (name, joining_open, archived) on public.classes to authenticated;
grant select, delete on public.class_members to authenticated;
grant select, delete, insert (class_id, lesson, note, due_at), update (note, due_at) on public.assignments to authenticated;
grant select, insert (assignment_id, student_id, goals_done, goals_total, complete, circuit),
      update (assignment_id, student_id, goals_done, goals_total, complete, circuit) on public.submissions to authenticated;

-- classes
drop policy if exists "classes: teacher or member reads" on public.classes;
create policy "classes: teacher or member reads" on public.classes for select to authenticated
  using (teacher_id = (select auth.uid()) or public.in_class(id));
drop policy if exists "classes: teacher creates" on public.classes;
create policy "classes: teacher creates" on public.classes for insert to authenticated
  with check (teacher_id = (select auth.uid()));
drop policy if exists "classes: teacher changes" on public.classes;
create policy "classes: teacher changes" on public.classes for update to authenticated
  using (teacher_id = (select auth.uid())) with check (teacher_id = (select auth.uid()));
drop policy if exists "classes: teacher deletes" on public.classes;
create policy "classes: teacher deletes" on public.classes for delete to authenticated
  using (teacher_id = (select auth.uid()));

-- members (joining goes through join_class)
drop policy if exists "members: teacher or self reads" on public.class_members;
create policy "members: teacher or self reads" on public.class_members for select to authenticated
  using (student_id = (select auth.uid()) or public.teaches_class(class_id));
drop policy if exists "members: teacher removes, student leaves" on public.class_members;
create policy "members: teacher removes, student leaves" on public.class_members for delete to authenticated
  using (student_id = (select auth.uid()) or public.teaches_class(class_id));

-- assignments
drop policy if exists "assignments: class reads" on public.assignments;
create policy "assignments: class reads" on public.assignments for select to authenticated
  using (public.teaches_class(class_id) or public.in_class(class_id));
drop policy if exists "assignments: teacher adds" on public.assignments;
create policy "assignments: teacher adds" on public.assignments for insert to authenticated
  with check (public.teaches_class(class_id));
drop policy if exists "assignments: teacher changes" on public.assignments;
create policy "assignments: teacher changes" on public.assignments for update to authenticated
  using (public.teaches_class(class_id)) with check (public.teaches_class(class_id));
drop policy if exists "assignments: teacher deletes" on public.assignments;
create policy "assignments: teacher deletes" on public.assignments for delete to authenticated
  using (public.teaches_class(class_id));

-- submissions
drop policy if exists "submissions: own or teacher reads" on public.submissions;
create policy "submissions: own or teacher reads" on public.submissions for select to authenticated
  using (student_id = (select auth.uid()) or public.teaches_class(public.assignment_class(assignment_id)));
drop policy if exists "submissions: student hands in" on public.submissions;
create policy "submissions: student hands in" on public.submissions for insert to authenticated
  with check (student_id = (select auth.uid()) and public.in_class(public.assignment_class(assignment_id)));
drop policy if exists "submissions: student updates" on public.submissions;
create policy "submissions: student updates" on public.submissions for update to authenticated
  using (student_id = (select auth.uid()))
  with check (student_id = (select auth.uid()) and public.in_class(public.assignment_class(assignment_id)));

-- profiles and progress: teachers see their students, students see their teachers' names
drop policy if exists "profiles: teacher sees students" on public.profiles;
create policy "profiles: teacher sees students" on public.profiles for select to authenticated
  using (public.teaches_student(id));
drop policy if exists "profiles: student sees teacher" on public.profiles;
create policy "profiles: student sees teacher" on public.profiles for select to authenticated
  using (public.is_my_teacher(id));
drop policy if exists "progress: teacher sees students" on public.progress;
create policy "progress: teacher sees students" on public.progress for select to authenticated
  using (public.teaches_student(user_id));

-- functions: only signed-in people may call them through the API
revoke all on function public.join_class(text) from public, anon;
grant execute on function public.join_class(text) to authenticated;
revoke all on function public.renew_class_code(uuid) from public, anon;
grant execute on function public.renew_class_code(uuid) to authenticated;
revoke all on function public.is_teacher(), public.teaches_class(uuid), public.in_class(uuid), public.teaches_student(uuid),
  public.is_my_teacher(uuid), public.assignment_class(uuid), public.new_class_code() from public, anon;
grant execute on function public.is_teacher(), public.teaches_class(uuid), public.in_class(uuid), public.teaches_student(uuid),
  public.is_my_teacher(uuid), public.assignment_class(uuid), public.new_class_code() to authenticated;
revoke all on function public.classes_guard(), public.assignments_guard(), public.submissions_stamp() from public, anon, authenticated;
