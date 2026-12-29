// What a change may open. "old" is what was there before it, by name, as in parts.mjs.
//
// At every stage, nothing new opens Supabase's own tables, except a rule for a member's own files or
// for a new file store. Nor does a new parent table go over an old one: its rules would count instead.
// "strict" is staging and live. There, a new rule on an old table keeps to the owner, or to the
// person column that the table's rules already use, and what was closed stays closed. On practice the
// people are invented, so sharing an old table is fine, and the two-member tests look after it.
import { supabaseSchemas } from "./safety.mjs";
import { Stop } from "./stop.mjs";

// Rules and access for members or visitors on Supabase's own tables. File rules are looked at below.
export async function supabaseDoors(client) {
  const { rows } = await client.query(
    `with tables as (
       select c.oid, n.nspname, c.relname, n.nspname || '.' || c.relname as name
       from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
       where n.nspname = any ($1::text[]) and n.nspname <> 'information_schema' and c.relkind in ('r', 'p', 'v', 'm', 'f')
         and not exists (
           select from pg_catalog.pg_depend d
           where d.classid = 'pg_catalog.pg_class'::pg_catalog.regclass and d.objid = c.oid and d.deptype = 'e'
         )
     )
     select t.name, pg_catalog.concat_ws(' ', p.policyname, p.cmd, p.roles::text, p.qual, '/', p.with_check) as door
     from tables t join pg_catalog.pg_policies p on p.schemaname = t.nspname and p.tablename = t.relname
     where p.permissive = 'PERMISSIVE' and p.roles && array['authenticated', 'anon', 'public']::name[]
       and t.name <> 'storage.objects'
     union all
     select t.name, pg_catalog.concat_ws(' ', who.role, may.may, a.attname)
     from tables t cross join (values ('anon'), ('authenticated')) who (role)
     cross join (values ('select'), ('insert'), ('update')) may (may)
     join pg_catalog.pg_attribute a on a.attrelid = t.oid and a.attnum > 0 and not a.attisdropped
     where pg_catalog.has_column_privilege(who.role, t.oid, a.attnum, may.may)
     union all
     select t.name, pg_catalog.concat_ws(' ', who.role, may.may)
     from tables t cross join (values ('anon'), ('authenticated')) who (role)
     cross join (values ('delete'), ('truncate')) may (may)
     where pg_catalog.has_table_privilege(who.role, t.oid, may.may)`,
    [supabaseSchemas],
  );
  return new Map(rows.map(({ name, door }) => [`${name} ${door}`, name]));
}

export async function leavesSupabaseAlone(client, earlier) {
  for (const [door, table] of await supabaseDoors(client))
    if (!earlier.has(door))
      throw new Stop(
        `This change opens ${table}, which Supabase looks after, so nothing was changed. Ask your assistant to leave Supabase's own tables alone.`,
      );
}

// A rule as Postgres prints it, made shorter. ME is whoever is asking. OWNER is true for the owner.
function plain(rule) {
  let says = rule
    .replace(
      /\( ?SELECT ((?:auth|public)\.)?(uid|is_owner)\(\) AS \w+\)/g,
      "$1$2()",
    )
    .replace(/::(text|uuid)\b(?!\[)/g, "")
    .replace(/\(storage\.foldername\(name\)\)\[1\]/g, "folder")
    .replace(/auth\.uid\(\)/g, "ME")
    .replace(/(?<![\w.])(public\.)?is_owner\(\)/g, "OWNER");
  for (let last; last !== says;) {
    last = says;
    says = says.replace(/\( ?SELECT (ME|OWNER) AS \w+\)/g, "$1");
    says = says.replace(/(?<![\w"])\((\w+|"[^"]+")\)/g, "$1");
  }
  return says;
}

// Postgres puts one pair of brackets round a list joined by "and", and one round each part of it. So
// when a rule starts with these, the rest can only narrow it.
const column = `(\\w+|"[^"]+")`;
const mine = `\\((?:ME = ${column}|${column} = ME)\\)`;
const alone = new RegExp(`^${mine}$`);
const listed = new RegExp(`^\\(${mine} AND .*\\)$`, "s");
const myFile = `\\((?:ME = (?:folder|owner_id|owner)|(?:folder|owner_id|owner) = ME)\\)`;
const myFiles = new RegExp(
  `^(?:${myFile}|\\((?:\\(bucket_id = '[^']+'\\) AND )?${myFile}(?: AND .*)?\\))$`,
  "s",
);
const oneStore =
  /^(?:\(bucket_id = '([^']+)'\)|\(\(bucket_id = '([^']+)'\) AND .*\))$/s;

export function keepsToOne(rule, columns) {
  const says = plain(rule);
  if (/^(?:OWNER|\(OWNER AND .*\))$/s.test(says)) return true;
  const [, first, second] = says.match(alone) ?? says.match(listed) ?? [];
  const name = first ?? second;
  return name !== undefined && name !== "ME" && columns.includes(name);
}
export function keepsToOwnFiles(rule, isOld) {
  const says = plain(rule);
  const [, first, second] = says.match(oneStore) ?? [];
  const store = first ?? second;
  return myFiles.test(says) || (store !== undefined && !isOld(store));
}
// The columns that a rule holds against whoever is asking. Postgres prints another table's columns
// with that table's name, so those don't count.
export const personColumns = (rule) =>
  [
    ...plain(rule).matchAll(
      new RegExp(
        `(?<![\\w."])${column} = ME\\b|\\bME = ${column}(?![\\w."])`,
        "g",
      ),
    ),
  ]
    .map(([, first, second]) => first ?? second)
    .filter((name) => name !== "ME");

// True of every rule this stops, the honest ones too: it reads only the plainest kind.
const cannotTell = (table) =>
  new Stop(
    `${table} is already in your app, and this change adds a way into it. The build can't be sure that each person's records stay private, so nothing was changed. To share, let each person press Share: that puts only what they choose in a new table. If this isn't for sharing, your assistant will find the rules that pass in AGENTS.md.`,
  );

export async function opensNothingOld(client, { old, now, strict }) {
  const { rows } = await client.query(
    `select case schemaname when 'public' then '' else schemaname || '.' end || tablename as table,
       policyname as name, cmd, pg_catalog.array_remove(array[qual, with_check], null) as says
     from pg_catalog.pg_policies
     where permissive = 'PERMISSIVE' and roles && array['authenticated', 'anon', 'public']::name[]`,
  );
  const rules = rows.map((rule) => ({
    ...rule,
    isNew: !old.has(`the rule "${rule.name}" on ${rule.table}`),
  }));
  for (const { table, isNew, says } of rules)
    if (
      isNew &&
      table === "storage.objects" &&
      !says.every((one) =>
        keepsToOwnFiles(one, (store) => old.has("the file store " + store)),
      )
    )
      throw new Stop(
        "This change would let somebody else reach people's files, so nothing was changed. A file rule may open only a member's own files, or a new file store.",
      );

  const added = [...now.keys()].filter((name) => !old.has(name));
  for (const name of added) {
    const under = name.match(/^the table .+ over (.+)$/)?.[1];
    if (under && old.has("the table " + under))
      throw new Stop(
        `This change puts a new table over ${under}, and the new one's rules would count instead. Nothing was changed. Ask your assistant to leave ${under} on its own.`,
      );
  }
  if (!strict) return;

  const isOldTable = (table) => old.has("the table " + table);
  const keeps = (rule) => {
    const columns = rules
      .filter(({ table, isNew }) => table === rule.table && !isNew)
      .flatMap(({ says }) => says.flatMap(personColumns));
    return rule.says.every((one) => keepsToOne(one, columns));
  };
  for (const rule of rules)
    if (rule.isNew && isOldTable(rule.table) && !keeps(rule))
      throw cannotTell(rule.table);
  for (const name of added) {
    const [, may, what] =
      name.match(/^members being able to (\w+) (?:in )?(.+)$/) ?? [];
    if (!what) continue;
    // An old column that was closed, or a new way in to an old table whose rules let others in.
    const table = isOldTable(what)
      ? what
      : old.has("the column " + what) && what.slice(0, what.lastIndexOf("."));
    if (!table) continue;
    const letsIn = rules.filter(
      (rule) =>
        rule.table === table && ["ALL", may.toUpperCase()].includes(rule.cmd),
    );
    if (table !== what || !letsIn.every(keeps)) throw cannotTell(table);
  }

  const { rows: functions } = await client.query(
    `select p.oid::pg_catalog.regprocedure::text as name, p.prosecdef as whole,
       p.prorettype = 'boolean'::pg_catalog.regtype and not p.proretset and p.provolatile <> 'v' as answers
     from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
     where n.nspname !~ '^pg_' and n.nspname <> all ($1::text[])
       and (n.nspname = 'public' or pg_catalog.has_schema_privilege('authenticated', n.oid, 'usage'))
       and p.prorettype not in ('pg_catalog.trigger'::pg_catalog.regtype, 'pg_catalog.event_trigger'::pg_catalog.regtype)
       and pg_catalog.has_function_privilege('authenticated', p.oid, 'execute')`,
    [supabaseSchemas],
  );
  for (const { name, whole, answers } of functions) {
    if (old.has("members using the function " + name)) continue;
    // "security definer" goes round every rule, and only a yes or no is sure to give nothing away.
    if (old.has("the function " + name) || (whole && !answers))
      throw new Stop(
        `This change lets members use the function ${name}, which can go round the rules, so nothing was changed. Ask your assistant to do that work in the app's API.`,
      );
  }
}
