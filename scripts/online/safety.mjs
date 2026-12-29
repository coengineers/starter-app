// What a stranger could reach, and the plainest ways one member could reach another's records. It
// can't tell a shared table from a private one: the two-member tests do that. The query names
// the system catalogue in full, so nothing a migration makes can stand in for it.

// Schemas that Supabase looks after. Everything else belongs to the app.
export const supabaseSchemas = [
  "information_schema",
  "auth",
  "storage",
  "realtime",
  "extensions",
  "graphql",
  "graphql_public",
  "vault",
  "pgbouncer",
  "cron",
  "net",
  "pgmq",
  "pgmq_public",
  "pgsodium",
  "pgsodium_masks",
  "pgtle",
  "tiger",
  "tiger_data",
  "topology",
  "supabase_functions",
  "supabase_migrations",
  "_analytics",
  "_realtime",
  "_supavisor",
];

const sentences = {
  unlocked: (name) => `The table "${name}" has row-level security off.`,
  visitors: (name) => `"${name}" is open to signed-out visitors.`,
  wholeTable: (name) =>
    `"${name}" shows every member's records. Add "with (security_invoker = on)" to a view, or keep it out of members' reach.`,
  anyMember: (name) => `Any member can change every record in "${name}".`,
  call: (name) => `Signed-out visitors can use the function "${name}".`,
  store: (name) => `The file store "${name}" is public.`,
  fileRule: (name) =>
    `The file rule "${name}" lets signed-out visitors in. Add "to authenticated".`,
};

const query = `
with app_schemas as (
  select n.oid, n.nspname, n.nspname = 'public' as is_public,
    pg_catalog.has_schema_privilege('anon', n.oid, 'usage') as visitor_in,
    pg_catalog.has_schema_privilege('authenticated', n.oid, 'usage') as member_in
  from pg_catalog.pg_namespace n
  where n.nspname !~ '^pg_' and n.nspname <> all ($1::text[])
),
relations as (
  select c.relname, c.relkind, c.relrowsecurity, s.is_public,
    case when s.is_public then c.relname else s.nspname || '.' || c.relname end as name,
    (s.visitor_in or s.is_public) and (
      pg_catalog.has_table_privilege('anon', c.oid, 'select, insert, update, delete, truncate, references, trigger')
      or pg_catalog.has_any_column_privilege('anon', c.oid, 'select, insert, update, references')
    ) as visitor,
    (s.member_in or s.is_public) and (
      pg_catalog.has_table_privilege('authenticated', c.oid, 'select, insert, update, delete, truncate, references, trigger')
      or pg_catalog.has_any_column_privilege('authenticated', c.oid, 'select, insert, update, references')
    ) as member,
    exists (
      select from pg_catalog.unnest(c.reloptions) o
      where pg_catalog.lower(o) in ('security_invoker=true', 'security_invoker=on', 'security_invoker=yes', 'security_invoker=1')
    ) as as_reader
  from pg_catalog.pg_class c
  join app_schemas s on s.oid = c.relnamespace
  where c.relkind in ('r', 'p', 'v', 'm', 'f')
    and not exists (
      select from pg_catalog.pg_depend d
      where d.classid = 'pg_catalog.pg_class'::pg_catalog.regclass and d.objid = c.oid and d.deptype = 'e'
    )
)
select 'unlocked' as problem, name from relations
where relkind in ('r', 'p') and not relrowsecurity and (is_public or visitor or member)
union all
select 'visitors', name from relations where visitor
union all
select 'wholeTable', name from relations
where member and (relkind in ('m', 'f') or (relkind = 'v' and not as_reader))
union all
select 'call', case when s.is_public then p.proname else s.nspname || '.' || p.proname end
from pg_catalog.pg_proc p
join app_schemas s on s.oid = p.pronamespace
where (s.visitor_in or s.is_public)
  and p.prorettype not in ('pg_catalog.trigger'::pg_catalog.regtype, 'pg_catalog.event_trigger'::pg_catalog.regtype)
  and pg_catalog.has_function_privilege('anon', p.oid, 'execute')
  and not exists (
    select from pg_catalog.pg_depend d
    where d.classid = 'pg_catalog.pg_proc'::pg_catalog.regclass and d.objid = p.oid and d.deptype = 'e'
  )
union all
select 'anyMember', p.tablename from pg_catalog.pg_policies p
join app_schemas s on s.nspname = p.schemaname
where p.permissive = 'PERMISSIVE' and p.cmd in ('UPDATE', 'DELETE', 'ALL') and p.qual = 'true'
  and p.roles && array['authenticated', 'public']::name[]
union all
select 'store', b.id from storage.buckets b where b.public
union all
select 'fileRule', p.policyname from pg_catalog.pg_policies p
where p.schemaname = 'storage' and p.permissive = 'PERMISSIVE' and p.roles && array['anon', 'public']::name[]
union all
select 'unlocked', 'storage.' || c.relname from pg_catalog.pg_class c
where c.relnamespace = 'storage'::pg_catalog.regnamespace and c.relname in ('objects', 'buckets') and not c.relrowsecurity
order by 1, 2`;

export async function openDoors(client) {
  const { rows } = await client.query(query, [supabaseSchemas]);
  return rows.map(({ problem, name }) => sentences[problem](name));
}
