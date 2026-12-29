-- Try again costs nothing more. Each line of a practice is known by a mark, which the server makes
-- from the line and a random number that only the page holds. So nobody can work back to the words.
-- Closed to members. Only the function below reads or writes it.
create table public.practice_lines (
  member_id uuid not null references auth.users(id) on delete cascade,
  line text not null check (line ~ '^[0-9a-f]{64}$'),
  asked_on date not null,
  tries smallint not null default 1,
  primary key (member_id, line)
);
alter table public.practice_lines enable row level security;
revoke all on public.practice_lines from anon, authenticated;

-- Takes one of the sixty for a new line, and nothing for the same line again. A line has three tries
-- in all, so it can't be used to get answer after answer.
create function public.take_line(this_line text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  this_day date := (now() at time zone 'Europe/London')::date;
  tried smallint;
begin
  perform public.my_practice_code();
  -- One at a time for each person, so two tries sent together can't both be the first.
  perform from public.practice_members where member_id = me for update;
  -- Yesterday's stay, for a line tried again just after midnight.
  delete from public.practice_lines where member_id = me and asked_on < this_day - 1;
  select tries into tried from public.practice_lines where member_id = me and line = this_line;
  if tried >= 3 then
    return 'tried';
  end if;
  if tried is null and not public.take_answers(1) then
    return 'enough';
  end if;
  insert into public.practice_lines as known (member_id, line, asked_on)
  values (me, this_line, this_day)
  on conflict (member_id, line) do update set tries = known.tries + 1;
  return 'taken';
end
$$;
grant execute on function public.take_line(text) to authenticated;
