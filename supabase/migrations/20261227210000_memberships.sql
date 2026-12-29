-- What each member has paid for, as Stripe last said. Members read their own and write nothing.
create table public.memberships (
  member_id uuid primary key references auth.users(id) on delete cascade,
  stripe_customer_id text not null unique,
  status text not null default 'ended' check (status in ('active', 'ended')),
  -- Empty when they paid once: there is no end.
  period_end timestamptz,
  -- They have stopped, and it stays open until period_end.
  stops boolean not null default false,
  -- When Stripe was last asked. A new row has never been checked.
  updated_at timestamptz not null default 'epoch'
);
alter table public.memberships enable row level security;
revoke all on public.memberships from anon, authenticated;
grant select on public.memberships to authenticated;
grant select, insert, update on public.memberships to service_role;
create policy own_membership_read on public.memberships for select to authenticated
using ((select auth.uid()) = member_id);

-- The messages from Stripe that have been dealt with. Closed to members.
create table public.stripe_events (
  id text primary key,
  type text not null,
  received_at timestamptz not null default now()
);
alter table public.stripe_events enable row level security;
revoke all on public.stripe_events from anon, authenticated;
grant select, insert on public.stripe_events to service_role;

-- For the rules on paid tables and paid files: using ((select public.is_member())).
-- Stripe can take a renewal a little late, so a paid month has one day's grace. It is false for
-- someone who was removed, and for members of a coach's live app while its door is shut.
create function public.is_member() returns boolean
language sql stable set search_path = '' as $$
  select exists (
    select from public.memberships
    where member_id = (select auth.uid()) and status = 'active'
      and (period_end is null or period_end > now() - interval '1 day')
  ) and (public.door_is_open() or public.is_owner())
$$;
grant execute on function public.is_member() to authenticated;
