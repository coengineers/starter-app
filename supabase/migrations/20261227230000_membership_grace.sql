-- The same rule as before, with 24 hours' grace in place of a calendar day. A calendar day is 23 or 25
-- hours long when the clocks change, and the app always counts 24.
create or replace function public.is_member() returns boolean
language sql stable set search_path = '' as $$
  select exists (
    select from public.memberships
    where member_id = (select auth.uid()) and status = 'active'
      and (period_end is null or period_end > now() - interval '24 hours')
  ) and (public.door_is_open() or public.is_owner())
$$;
