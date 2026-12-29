// What a running app leans on: its tables, columns, rules, views, functions, file stores and what
// members may do.
// Each has a name to print and a fingerprint of what it says, so a part that was made again
// differently counts as changed. The query names the system catalogue in full, so nothing a migration
// makes can stand in for it. If it can't be asked, the build stops.
import { supabaseSchemas } from "./safety.mjs";

export const appSchemas = [
  ...supabaseSchemas,
  "practice_build",
  "live_build",
  "live_copies",
];

const query = `
with app as (
  select n.oid, case n.nspname when 'public' then '' else n.nspname || '.' end as start, n.nspname
  from pg_catalog.pg_namespace n
  where n.nspname !~ '^pg_' and n.nspname <> all ($1::text[])
),
relations as (
  select c.oid, c.relkind, c.reloptions, app.start || c.relname as name
  from pg_catalog.pg_class c join app on app.oid = c.relnamespace
  where c.relkind in ('r', 'p', 'v', 'm')
),
functions as (
  select p.oid, p.oid::pg_catalog.regprocedure::text as name
  from pg_catalog.pg_proc p join app on app.oid = p.pronamespace
  where p.prokind <> 'a'
),
who (name, role) as (values ('members', 'authenticated'), ('the app', 'service_role')),
parts as (
  select 'the table ' || name as name, relkind::text as says from relations where relkind in ('r', 'p')
  union all
  select 'the table ' || i.inhparent::pg_catalog.regclass::text || ' over ' || r.name, 'yes'
  from pg_catalog.pg_inherits i join relations r on r.oid = i.inhrelid
  union all
  select 'the view ' || name, pg_catalog.concat_ws(' ', relkind, reloptions::text, pg_catalog.pg_get_viewdef(oid))
  from relations where relkind in ('v', 'm')
  union all
  select 'the column ' || r.name || '.' || a.attname,
    pg_catalog.concat_ws(' ', pg_catalog.format_type(a.atttypid, a.atttypmod), a.attnotnull, a.attidentity, a.attgenerated,
      pg_catalog.pg_get_expr(d.adbin, d.adrelid))
  from relations r
  join pg_catalog.pg_attribute a on a.attrelid = r.oid and a.attnum > 0 and not a.attisdropped
  left join pg_catalog.pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
  where r.relkind in ('r', 'p')
  union all
  select 'the limit "' || k.conname || '" on ' || r.name, pg_catalog.pg_get_constraintdef(k.oid)
  from pg_catalog.pg_constraint k join relations r on r.oid = k.conrelid
  union all
  select 'the limit "' || c.relname || '" on ' || r.name, pg_catalog.pg_get_indexdef(x.indexrelid)
  from pg_catalog.pg_index x
  join relations r on r.oid = x.indrelid
  join pg_catalog.pg_class c on c.oid = x.indexrelid
  where x.indisunique and not exists (select from pg_catalog.pg_constraint k where k.conindid = x.indexrelid)
  union all
  select 'the rule "' || p.policyname || '" on ' || coalesce(app.start, 'storage.') || p.tablename,
    pg_catalog.concat_ws(' ', p.permissive, p.cmd, p.roles::text, p.qual, '/', p.with_check)
  from pg_catalog.pg_policies p left join app on app.nspname = p.schemaname
  where app.oid is not null or p.schemaname = 'storage'
  union all
  select 'the file store ' || id, pg_catalog.concat_ws(' ', public, file_size_limit, allowed_mime_types::text) from storage.buckets
  union all
  select 'the function ' || name, pg_catalog.pg_get_functiondef(oid) from functions
  union all
  select who.name || ' using the function ' || f.name, 'yes'
  from functions f cross join who
  where pg_catalog.has_function_privilege(who.role, f.oid, 'execute')
  union all
  select 'the trigger "' || t.tgname || '" on ' || t.tgrelid::pg_catalog.regclass::text,
    pg_catalog.pg_get_triggerdef(t.oid) || t.tgenabled::text
  from pg_catalog.pg_trigger t join functions f on f.oid = t.tgfoid
  where not t.tgisinternal
  union all
  select who.name || ' being able to ' || pg_catalog.lower(may.may) || ' in ' || r.name, 'yes'
  from relations r cross join who cross join (values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE')) may (may)
  where pg_catalog.has_table_privilege(who.role, r.oid, may.may)
  union all
  select who.name || ' being able to ' || pg_catalog.lower(may.may) || ' ' || r.name || '.' || a.attname, 'yes'
  from relations r cross join who cross join (values ('SELECT'), ('INSERT'), ('UPDATE')) may (may)
  join pg_catalog.pg_attribute a on a.attnum > 0 and not a.attisdropped
  where a.attrelid = r.oid and pg_catalog.has_column_privilege(who.role, r.oid, a.attnum, may.may)
    and not pg_catalog.has_table_privilege(who.role, r.oid, may.may)
)
select name, pg_catalog.md5(says) as says from parts order by name`;

export async function partsOf(client) {
  const { rows } = await client.query(query, [appSchemas]);
  return new Map(rows.map(({ name, says }) => [name, says]));
}

// Each table that isn't Supabase's, with its columns.
async function tablesIn(client) {
  const { rows } = await client.query(
    `select pg_catalog.format('%I.%I', n.nspname, c.relname) as name,
       'the table ' || case n.nspname when 'public' then '' else n.nspname || '.' end || c.relname as part,
       pg_catalog.string_agg(pg_catalog.quote_ident(a.attname), ', ' order by a.attnum) as columns
     from pg_catalog.pg_class c
     join pg_catalog.pg_namespace n on n.oid = c.relnamespace
     join pg_catalog.pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
     where c.relkind in ('r', 'p') and n.nspname !~ '^pg_' and n.nspname <> all ($1::text[])
     group by 1, 2`,
    [appSchemas],
  );
  return rows;
}

// Whether anything in here belongs to a person: a file, or a record that names somebody's account.
export async function holdsRecords(client) {
  const files = await client.query("select from storage.objects limit 1");
  if (files.rowCount) return true;
  for (const { name } of await tablesIn(client)) {
    const { rowCount } = await client.query(
      `select from ${name} saved_row join auth.users person on pg_catalog.strpos(saved_row::text, person.id::text) > 0 limit 1`,
    );
    if (rowCount) return true;
  }
  return false;
}

// One number for each record, made from what it holds. However a change is made, a record that was
// altered or lost no longer has its number.
const numbers = ({ name, columns }) =>
  `select pg_catalog.hashtextextended(row(${columns})::text, 0) from ${name}`;

// How often a record of the people and files that Supabase looks after was changed or deleted. File
// stores are among the parts. Postgres may still be counting what this connection did just before.
async function rewrites(client) {
  const { rows } = await client.query(
    `select pg_catalog.format('%I.%I', schemaname, relname) as name, (n_tup_upd + n_tup_del)::int as count
     from pg_catalog.pg_stat_xact_all_tables
     where schemaname = any (array['auth', 'storage']) and relname <> 'buckets'`,
  );
  return new Map(rows.map(({ name, count }) => [name, count]));
}

// What is there now. Runs before a change is tried, in the same transaction.
export async function holds(client) {
  const tables = await tablesIn(client);
  await client.query(
    "create temporary table saved_before (name text, number bigint) on commit drop",
  );
  for (const table of tables)
    await client.query(
      `insert into pg_temp.saved_before select $1, * from (${numbers(table)}) as one`,
      [table.name],
    );
  return {
    tables,
    parts: await partsOf(client),
    rewritten: await rewrites(client),
  };
}

// What a change altered or took away, by name. Nothing here means that it only added.
export async function altered(client, { tables, parts, rewritten }, now) {
  const changed = [...parts]
    .filter(([name, says]) => now.get(name) !== says)
    .map(([name]) => name);
  if (changed.length || !tables) return changed;
  // Every column is still there and the same, so the records can be compared. New records and new
  // columns are fine.
  for (const table of tables) {
    const { rows } = await client.query(
      `select exists (
         select number from pg_temp.saved_before where name = $1 except all ${numbers(table)}
       ) as lost`,
      [table.name],
    );
    if (rows[0].lost) changed.push(`what is saved in ${table.name}`);
  }
  for (const [name, count] of await rewrites(client))
    if (count > (rewritten.get(name) ?? 0))
      changed.push(`what is saved in ${name}`);
  return changed;
}
