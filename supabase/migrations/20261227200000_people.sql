-- One person runs this app. The build writes their email here: member A on a practice copy, and
-- LIVE_OWNER_EMAIL on a coach's live app. An Everyday live app has nobody here. Only a coach's live
-- app has a door, so it is open everywhere else. Members can't read or change this table.
create table public.app_owner (
  only_one boolean primary key default true check (only_one),
  email text,
  has_door boolean not null default false,
  door_open boolean not null default false
);
alter table public.app_owner enable row level security;
revoke all on public.app_owner from anon, authenticated;

create function public.is_owner() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select from public.app_owner o
    join auth.users u on pg_catalog.lower(u.email) = pg_catalog.lower(o.email)
    where u.id = (select auth.uid()) and u.email_confirmed_at is not null
  )
$$;
grant execute on function public.is_owner() to authenticated;

-- Someone who was removed can hold their old pass for up to an hour. This is false for them.
create function public.still_in() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select from auth.users
    where id = (select auth.uid()) and (banned_until is null or banned_until < now())
  )
$$;
grant execute on function public.still_in() to authenticated;
create policy still_in on storage.objects as restrictive for all to authenticated
using ((select public.still_in())) with check ((select public.still_in()));

create function public.door_is_open() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select door_open from public.app_owner), false) and public.still_in()
$$;
grant execute on function public.door_is_open() to authenticated;

create function public.set_door(let_in boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_owner() then
    raise exception 'Only the owner' using errcode = '42501';
  end if;
  update public.app_owner set door_open = let_in where has_door;
end
$$;
grant execute on function public.set_door(boolean) to authenticated;

-- A joining link works once, for seven days, for one email. Only its hash is kept.
create table public.people_links (
  id uuid primary key default gen_random_uuid(),
  email text not null check (char_length(email) between 3 and 254),
  link_hash text not null unique,
  expires_at timestamptz not null default now() + interval '7 days',
  used_at timestamptz,
  removed_at timestamptz,
  user_id uuid references auth.users(id) on delete set null
);
create unique index one_link_each on public.people_links (lower(email)) where removed_at is null;
alter table public.people_links enable row level security;
revoke all on public.people_links from anon, authenticated;
grant select, insert, update on public.people_links to authenticated;
grant select, insert, update on public.people_links to service_role;
create policy owner_only on public.people_links for all to authenticated
using ((select public.is_owner())) with check ((select public.is_owner()));

-- Finds the account for an email, and the account that a joining link made. Removing someone may only
-- delete the second kind. Members can't call these.
create function public.account_of(person_email text) returns uuid
language sql stable security definer set search_path = '' as $$
  select id from auth.users
  where pg_catalog.lower(email) = pg_catalog.lower(person_email) and not is_sso_user
$$;
grant execute on function public.account_of(text) to service_role;

create function public.account_from(link uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select id from auth.users where raw_app_meta_data ->> 'people_link' = link::text
$$;
grant execute on function public.account_from(uuid) to service_role;

-- Everything else someone leaves behind: their files in any store, and the copies that the build
-- keeps from before the last change to live. A copied record may not say whose it is, so removing
-- someone empties them all. Members can't call these.
create function public.files_of(person uuid) returns table (store text, path text)
language sql stable security definer set search_path = '' as $$
  select bucket_id, name from storage.objects
  where (storage.foldername(name))[1] = person::text or owner_id = person::text
  limit 1000
$$;
grant execute on function public.files_of(uuid) to service_role;

create function public.empty_copies() returns void
language plpgsql security definer set search_path = '' as $$
declare item record;
begin
  for item in
    select tablename from pg_catalog.pg_tables where schemaname = 'live_copies'
  loop
    execute pg_catalog.format('truncate live_copies.%I', item.tablename);
  end loop;
end
$$;
grant execute on function public.empty_copies() to service_role;
