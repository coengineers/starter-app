-- The practice conversation. Nothing here holds a word of what was typed or said.

-- One row for each person who practises: the code that stands in for their name in the count, and
-- how many answers they have had today. They can read their own. Only the functions below write it.
create table public.practice_members (
  member_id uuid primary key references auth.users(id) on delete cascade,
  code text not null unique,
  today date not null,
  answers smallint not null default 0,
  finished smallint not null default 0
);
alter table public.practice_members enable row level security;
revoke all on public.practice_members from anon, authenticated;
grant select on public.practice_members to authenticated;
create policy own_row on public.practice_members for select to authenticated
using ((select auth.uid()) = member_id);

-- The count. One row for each finished practice, and only the owner reads it. `person` is the id
-- of one of the made-up people. The server checks it is one of them, and the owner's page shows only
-- names it knows, so what somebody puts here by hand is never read out to the owner. When somebody is
-- removed their rows go too, so whoever is given their code next starts with none.
create table public.practice_counts (
  member_code text not null references public.practice_members(code) on delete cascade,
  practised_on date not null,
  person text not null check (person ~ '^[a-z0-9-]{1,40}$'),
  how text not null check (how in ('typed', 'spoken')),
  minutes smallint not null check (minutes between 1 and 240)
);
alter table public.practice_counts enable row level security;
revoke all on public.practice_counts from anon, authenticated;
grant select on public.practice_counts to authenticated;
create policy owner_reads on public.practice_counts for select to authenticated
using ((select public.is_owner()));

-- A person's own code, such as K7. Made once, at random, so it says nothing about who or when.
create function public.my_practice_code() returns text
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  mine text;
begin
  if me is null then
    raise exception 'Sign in first' using errcode = '42501';
  end if;
  for try in 1..100 loop
    select code into mine from public.practice_members where member_id = me;
    if found then
      return mine;
    end if;
    insert into public.practice_members (member_id, code, today)
    values (
      me,
      substr('ABCDEFGHJKLMNPQRSTUVWXYZ', 1 + floor(random() * 24)::int, 1) || (2 + floor(random() * 98)::int),
      (now() at time zone 'Europe/London')::date
    )
    on conflict do nothing;
  end loop;
  raise exception 'No code is free';
end
$$;
grant execute on function public.my_practice_code() to authenticated;

-- Sixty answers a day for each person. False means today's are used.
create function public.take_answers(how_many integer) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  this_day date := (now() at time zone 'Europe/London')::date;
begin
  if how_many is null or how_many not between 1 and 60 then
    raise exception 'Ask for 1 to 60' using errcode = '22023';
  end if;
  perform public.my_practice_code();
  update public.practice_members
  set answers = case when today = this_day then answers else 0 end + how_many,
      finished = case when today = this_day then finished else 0 end,
      today = this_day
  where member_id = (select auth.uid())
    and case when today = this_day then answers else 0 end + how_many <= 60;
  return found;
end
$$;
grant execute on function public.take_answers(integer) to authenticated;

-- A practice counts once it has had an answer, so nobody can add more rows than answers.
create function public.finish_practice(with_person text, how_said text, minutes_long integer) returns void
language plpgsql security definer set search_path = '' as $$
declare
  mine text;
begin
  update public.practice_members set finished = finished + 1
  where member_id = (select auth.uid()) and finished < answers
  returning code into mine;
  if mine is not null then
    insert into public.practice_counts (member_code, practised_on, person, how, minutes)
    values (mine, (now() at time zone 'Europe/London')::date, with_person, how_said, minutes_long);
  end if;
end
$$;
grant execute on function public.finish_practice(text, text, integer) to authenticated;
