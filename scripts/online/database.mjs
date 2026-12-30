import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import pg from "pg";
import { altered, holds, holdsRecords, partsOf } from "./parts.mjs";
import {
  leavesSupabaseAlone,
  opensNothingOld,
  supabaseDoors,
} from "./reach.mjs";
import { openDoors, supabaseSchemas } from "./safety.mjs";
import { Stop } from "./stop.mjs";

const supabaseTool = "supabase@2.72.7";
export const practiceMembers = [
  "member-a@example.test",
  "member-b@example.test",
];
export const tester = "tester@example.test";
const somethingElse = (app) =>
  `This database already holds something else, so nothing was changed. Make a new Supabase project called ${app} and use its address in ${app.toUpperCase()}_DATABASE_URL.`;

export const asleep = (app) =>
  `Your ${app} database didn't answer. It may be asleep. Open Supabase, choose your project and press Resume project. Wait two minutes, then press Retry build.`;

export async function openDatabase(app, { url, encrypted }) {
  const client = new pg.Client({
    connectionString: url,
    // Supabase signs its own certificates, so the connection is encrypted but not name-checked.
    ssl: encrypted ? { rejectUnauthorized: false } : false,
    connectionTimeoutMillis: 20_000,
  });
  // Without this, a dropped connection prints its details to the build log.
  client.on("error", () => {});
  try {
    await client.connect();
    // No lock is taken here. Supabase's pooler can keep a session after its build has gone, and a
    // lock left in one would stop every build after it.
    await client.query("select 1");
    return client;
  } catch (error) {
    await client.end().catch(() => {});
    throw new Stop(
      error?.code === "28P01"
        ? `The password in ${app.toUpperCase()}_DATABASE_URL didn't work. In Supabase, open Database Settings, press Reset database password, put the new one in the address, then press Retry build.`
        : asleep(app),
    );
  }
}

export function readMigrations(root) {
  const folder = join(root, "supabase/migrations");
  const seen = new Set();
  return readdirSync(folder)
    .filter((file) => file.endsWith(".sql"))
    .sort()
    .map((file) => {
      const version = /^(\d{14})_.+\.sql$/.exec(file)?.[1];
      if (!version)
        throw new Stop(
          `${file} needs a date and time at the front of its name, like 20270104093000_journal.sql.`,
        );
      if (seen.has(version))
        throw new Stop(`${file} has the same date and time as another file.`);
      seen.add(version);
      const sql = readFileSync(join(folder, file), "utf8").replaceAll(
        "\r\n",
        "\n",
      );
      return {
        file,
        version,
        sql,
        hash: createHash("sha256").update(sql).digest("hex"),
      };
    });
}

export async function appliedVersions(client) {
  const { rows } = await client.query(
    "select pg_catalog.to_regclass('supabase_migrations.schema_migrations') is not null as found",
  );
  if (!rows[0].found) return [];
  const applied = await client.query(
    "select version from supabase_migrations.schema_migrations",
  );
  return applied.rows.map(({ version }) => version);
}

// Stops unless this is a new project with nothing of anybody's in it.
export async function mustBeNew(client, app) {
  const { rows } = await client.query(
    `select exists (
       select from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
       where c.relkind in ('r', 'p', 'v', 'm', 'f') and n.nspname !~ '^pg_' and n.nspname <> all ($1::text[])
     ) or exists (select from storage.buckets) as used`,
    [supabaseSchemas],
  );
  if (rows[0].used || (await appliedVersions(client)).length)
    throw new Stop(somethingElse(app));
}

// What has to happen: which migrations are waiting, and whether practice must be made fresh first.
// Main and every change share one practice database, and migrations only add. So a table that this
// code doesn't know is left alone, unless main itself lost it or it is in the way of a new one.
// A change may never take away what the main address needs.
// The practice_build schema is the mark this build leaves on a database it set up. Without that
// mark it changes only an empty project, so it can never clear a database with real records in it.
export async function compare(client, migrations, { change, staging } = {}) {
  const applied = await appliedVersions(client);
  const marked = await client.query(
    "select pg_catalog.to_regclass('practice_build.migrations') is not null as found",
  );
  // The list of main's parts is written last, so main's first build has finished once it is there.
  const finished =
    marked.rows[0].found &&
    (
      await client.query(
        "select from practice_build.parts where on_main limit 1",
      )
    ).rowCount > 0;
  // Whatever main puts in first is main's, so nothing else may go before it.
  if (change && !finished)
    throw new Stop(
      "Your main address isn't set up yet, so this change has to wait. In Cloudflare, open the build for main and press Retry build. Then come back to this one.",
    );
  if (!marked.rows[0].found) {
    await mustBeNew(client, "practice");
    const people = await client.query("select from auth.users limit 1");
    if (people.rowCount) throw new Stop(somethingElse("practice"));
    return {
      first: true,
      fresh: false,
      whole: true,
      staging,
      cleared: false,
      waiting: migrations,
    };
  }
  const kept = await client.query(
    "select version, hash, on_main from practice_build.migrations",
  );
  const mark = await client.query("select from practice_build.cleared");
  const cleared = mark.rowCount > 0;
  const known = new Map(kept.rows.map((row) => [row.version, row]));
  if (applied.some((version) => !known.has(version)))
    throw new Stop(
      "A database change ran without a record of its file. Nothing was changed. Paste this line to your assistant and ask what to try next.",
    );
  const onMain = (version) => known.get(version)?.on_main;
  const waiting = migrations.filter(
    ({ version }) => !applied.includes(version),
  );
  const missing = applied.filter(
    (version) => !migrations.some((one) => one.version === version),
  );
  const edited = migrations.filter(
    ({ version, hash }) =>
      applied.includes(version) && known.get(version).hash !== hash,
  );
  const changed = waiting.length > 0 || edited.length > 0;
  if (change) {
    const old = edited.find(({ version }) => onMain(version));
    if (old)
      throw new Stop(
        `${old.file} is already on your main address, so it can't change. Put it back and add a new file instead.`,
      );
    if (changed && missing.some(onMain))
      throw new Stop(
        "This change is behind your main address. Ask your assistant to bring it up to date with main.",
      );
  }
  const undone =
    edited.length > 0 ||
    (missing.length > 0 && waiting.length > 0) ||
    (!change && missing.some(onMain));
  // The one time that practice becomes staging. Any other clearing is a rebuild.
  const turning = Boolean(staging) && !cleared;
  const fresh = undone || turning;
  return {
    // A build counts as the first until one has finished, so Retry can carry on where it stopped.
    first: !finished && !(await holdsRecords(client)),
    sharesMain: Boolean(change),
    fresh,
    rebuild: fresh && !turning,
    // Nothing from a change that is still open is in there, so all of it is main's.
    whole: !change && (fresh || !missing.length),
    staging,
    cleared,
    waiting: fresh ? migrations : waiting,
  };
}

// Every table, view and file store that isn't Supabase's, by name.
async function thingsIn(client) {
  const { rows } = await client.query(
    `select pg_catalog.format('%I.%I', n.nspname, c.relname) as name, c.relkind = 'r' as records
     from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
     where c.relkind in ('r', 'p', 'v', 'm', 'f') and n.nspname !~ '^pg_' and n.nspname <> all ($1::text[])
       and not exists (
         select from pg_catalog.pg_depend d
         where d.classid = 'pg_catalog.pg_class'::pg_catalog.regclass and d.objid = c.oid and d.deptype = 'e'
       )
     union all select 'file store ' || id, false from storage.buckets
     order by 1`,
    [[...supabaseSchemas, "practice_build"]],
  );
  return rows;
}

// A stranger can type an email into Supabase's own sign-up. Until they confirm it they can't sign in,
// so they have nothing here. They are left alone, and only stop practice becoming staging.
const neverIn =
  "email_confirmed_at is null and phone_confirmed_at is null and last_sign_in_at is null";

// Empties a practice database that this build set up. It clears only what this app's migrations
// made and the practice people, all by name. If anything else is in there, it stops.
export async function clearPractice(client, { rebuild = false } = {}) {
  const people = [...practiceMembers, tester];
  const { rows } = await client.query(
    `select (select count(*)::int from auth.users where (email is null or email <> all ($1::text[])) and not ($2 and ${neverIn})) as others,
       (select count(*)::int from auth.users where email = any ($1::text[])) as people, (select count(*)::int from storage.objects) as files`,
    [people, rebuild],
  );
  const made = await client.query("select name from practice_build.things");
  const ours = new Set(made.rows.map(({ name }) => name));
  const things = await thingsIn(client);
  const strange = things.filter(({ name }) => !ours.has(name));
  if (rows[0].others || strange.length)
    throw new Stop(
      `Your practice records need clearing, but the database holds ${strange.length ? `something this app didn't make: ${strange.map(({ name }) => name).join(", ")}` : "an account this app didn't make"}. Nothing was cleared. Paste this line to your assistant and ask what to try next.`,
    );
  let records = 0;
  for (const { name } of things.filter((thing) => thing.records))
    records += (await client.query(`select count(*)::int as n from ${name}`))
      .rows[0].n;
  await client.query(
    "select pg_catalog.set_config('storage.allow_delete_query', 'true', true), pg_catalog.set_config('practice_build.keep', $1, true)",
    [[...supabaseSchemas, "public", "practice_build"].join(",")],
  );
  await client.query(`do $clear$
declare item record; command text;
begin
  for item in select policyname, tablename from pg_catalog.pg_policies where schemaname = 'storage' loop
    execute pg_catalog.format('drop policy %I on storage.%I', item.policyname, item.tablename);
  end loop;
  delete from storage.objects;
  delete from storage.buckets;
  for item in
    select n.nspname from pg_catalog.pg_namespace n
    where n.nspname !~ '^pg_'
      and n.nspname <> all (pg_catalog.string_to_array(pg_catalog.current_setting('practice_build.keep'), ','))
  loop
    execute pg_catalog.format('drop schema %I cascade', item.nspname);
  end loop;
  -- One at a time, because dropping a table takes what leans on it as well.
  loop
    select pg_catalog.format('drop %s %s cascade', thing.kind, thing.name) into command from (
      select case c.relkind when 'v' then 'view' when 'm' then 'materialized view' when 'f' then 'foreign table' when 'S' then 'sequence' else 'table' end as kind,
        c.oid::pg_catalog.regclass::text as name, case c.relkind when 'S' then 2 else 1 end as turn,
        'pg_catalog.pg_class'::pg_catalog.regclass as classid, c.oid as objid
      from pg_catalog.pg_class c
      where c.relnamespace = 'public'::pg_catalog.regnamespace and c.relkind in ('r', 'p', 'v', 'm', 'f', 'S')
      union all
      select case p.prokind when 'p' then 'procedure' when 'a' then 'aggregate' else 'function' end,
        p.oid::pg_catalog.regprocedure::text, 3, 'pg_catalog.pg_proc'::pg_catalog.regclass, p.oid
      from pg_catalog.pg_proc p
      where p.pronamespace = 'public'::pg_catalog.regnamespace
        and p.prorettype <> 'pg_catalog.event_trigger'::pg_catalog.regtype
      union all
      select 'type', t.oid::pg_catalog.regtype::text, 4, 'pg_catalog.pg_type'::pg_catalog.regclass, t.oid
      from pg_catalog.pg_type t
      where t.typnamespace = 'public'::pg_catalog.regnamespace and t.typtype in ('c', 'd', 'e', 'r')
    ) thing
    where not exists (
      select from pg_catalog.pg_depend d
      where d.classid = thing.classid and d.objid = thing.objid and d.deptype = 'e'
    )
    order by thing.turn limit 1;
    exit when not found;
    execute command;
  end loop;
  delete from supabase_migrations.schema_migrations;
  delete from practice_build.things;
end $clear$`);
  await client.query("delete from auth.users where email = any ($1::text[])", [
    people,
  ]);
  return { records, files: rows[0].files, people: rows[0].people };
}

// PostgreSQL refuses a begin or a commit inside "execute", so a migration can't step out of the trial.
async function tryMigration(client, { file, sql }) {
  await client.query("reset role");
  await client.query("reset search_path");
  await client.query(
    "select pg_catalog.set_config('practice_build.sql', $1, true)",
    [sql],
  );
  try {
    await client.query(
      "do $try$ begin execute pg_catalog.current_setting('practice_build.sql'); end $try$",
    );
  } catch (error) {
    if (error?.code === "0A000" && /transaction commands/.test(error.message))
      throw new Stop(
        `${file} has its own begin or commit. Take it out. The build already does that.`,
      );
    // Only the code and the line. PostgreSQL's own words can quote a record.
    const line = error?.internalPosition
      ? `, line ${sql.slice(0, Number(error.internalPosition)).split("\n").length}`
      : "";
    throw new Stop(
      `${file} didn't run${/^\w{5}$/.test(error?.code) ? ` (PostgreSQL code ${error.code}${line})` : ""}. Nothing was changed.`,
    );
  }
}

// The safety check. Every waiting migration runs in one transaction that is always undone.
// Gives back the names of what the migrations made. The live app looks at more: "before" runs ahead
// of the migrations, and "after" gets what it found.
export async function trial(
  client,
  { fresh, rebuild, waiting },
  { before, after } = {},
) {
  // With people using the app, "before" and "after" have to see the same moment.
  await client.query(
    before ? "begin isolation level repeatable read" : "begin",
  );
  try {
    await client.query("set local lock_timeout = '15s'");
    const found = await before?.(client);
    if (fresh) await clearPractice(client, { rebuild });
    const names = async () => (await thingsIn(client)).map(({ name }) => name);
    const earlier = new Set(await names());
    const doors = await supabaseDoors(client);
    for (const migration of waiting) await tryMigration(client, migration);
    await client.query("reset role");
    await client.query("reset search_path");
    const open = await openDoors(client);
    if (open.length)
      throw new Stop(
        [
          "This change was stopped to keep people's records private.",
          ...open,
          "Nothing was changed. Your database is as it was.",
        ].join("\n"),
      );
    await leavesSupabaseAlone(client, doors);
    const made = (await names()).filter((name) => !earlier.has(name));
    return { made, ...(await after?.(client, found)) };
  } finally {
    await client.query("rollback");
  }
}

// Every change is built into the same practice database that the main address uses. So a change may
// add, but not alter or take away anything that main put there. It may still alter what it added
// itself. Practice holds invented people, so until it is staging a change may also open an old table.
async function sparesMain(client, { plan, found, strict }) {
  const kept = plan.first
    ? []
    : (
        await client.query(
          "select name, says from practice_build.parts where on_main",
        )
      ).rows;
  const parts = new Map(kept.map(({ name, says }) => [name, says]));
  const now = await partsOf(client);
  if (plan.sharesMain) {
    const changed = await altered(
      client,
      {
        parts,
        tables: found?.tables.filter(({ part }) => parts.has(part)),
        rewritten: found?.rewritten,
      },
      now,
    );
    if (changed.length)
      throw new Stop(
        `Your main address is using something this change alters or takes away: ${changed.join(", ")}. Nothing was changed. Ask your assistant to leave that part as it is.`,
      );
  }
  await opensNothingOld(client, { old: parts, now, strict });
}
// With nothing waiting there is nothing to judge.
export const practiceTrial = (client, plan, { strict = false } = {}) =>
  trial(
    client,
    plan,
    plan.waiting.length
      ? {
          // Once practice is made fresh there are no records left to compare.
          before: plan.sharesMain && !plan.fresh ? holds : undefined,
          after: (_, found) => sparesMain(client, { plan, found, strict }),
        }
      : {},
  );

// Writes down what is in practice now, and which of it is main's.
async function keepParts(client, { whole, change }) {
  const parts = [...(await partsOf(client))];
  await client.query(
    `with old as (delete from practice_build.parts returning name, on_main)
     insert into practice_build.parts
     select part.name, part.says, $3::boolean or coalesce(old.on_main, $4::boolean)
     from unnest($1::text[], $2::text[]) part (name, says) left join old on old.name = part.name`,
    [
      parts.map(([name]) => name),
      parts.map(([, says]) => says),
      whole,
      !change,
    ],
  );
}

// The tool gets the address and nothing else from the build, and nothing it says is printed.
function runSupabase(root, ...args) {
  const { PATH, HOME, TMPDIR } = process.env;
  const result = spawnSync("npx", ["--yes", supabaseTool, ...args], {
    cwd: root,
    stdio: "ignore",
    timeout: 10 * 60_000,
    env: {
      PATH,
      HOME,
      ...(TMPDIR && { TMPDIR }),
      CI: "1",
      SUPABASE_TELEMETRY_DISABLED: "1",
      DO_NOT_TRACK: "1",
    },
  });
  return result.status === 0;
}

// The tool that applies migrations is fetched before anything changes, so a bad connection can't
// leave a database part ready.
export function fetchTool(root) {
  if (!runSupabase(root, "--version"))
    throw new Stop(
      "Cloudflare couldn't fetch a tool the build needs. Nothing was changed. Press Retry build.",
    );
}

// All of it goes in, or none of it does.
async function together(client, work) {
  await client.query("begin");
  let saving = false;
  try {
    await work();
    saving = true;
    await client.query("commit");
  } catch (error) {
    const connected = await client.query("rollback").then(
      () => true,
      () => false,
    );
    // The database may have saved it all and been cut off before it could say so.
    if (!saving || connected) throw error;
    const unsure = new Stop(
      "The line to your database dropped at the last step, so this may or may not have saved. Press Retry build. It's safe to run again.",
    );
    unsure.partWay = true;
    throw unsure;
  }
}

// Runs the migrations as the trial just did, in the transaction that cleared practice. Supabase's
// tool has a connection of its own, so if it stopped, practice would be left with no sign-in.
async function runMigrations(client, { waiting, onMain }) {
  for (const migration of waiting) {
    await tryMigration(client, migration);
    await client.query("reset role");
    await client.query("reset all");
    // Where Supabase's tool looks to see what has run.
    await client.query(
      "insert into supabase_migrations.schema_migrations (version, name, statements) values ($1, $2, array[$3])",
      [migration.version, migration.file.slice(15, -4), migration.sql],
    );
  }
  await noteFiles(client, { waiting, app: "practice", onMain });
}

// Makes the change for real. "people" makes the practice people. Gives back how much was cleared,
// or null.
export async function keep(
  client,
  root,
  { toolUrl, migrations, plan, made, change, people },
) {
  let gone = null;
  await together(client, async () => {
    await client.query(
      `create schema if not exists practice_build;
       create table if not exists practice_build.migrations (version text primary key, hash text not null, on_main boolean not null);
       create table if not exists practice_build.things (name text primary key);
       create table if not exists practice_build.parts (name text, says text not null, on_main boolean not null);
       create table if not exists practice_build.cleared (at timestamptz primary key);
       alter table practice_build.migrations enable row level security;
       alter table practice_build.things enable row level security;
       alter table practice_build.parts enable row level security;
       alter table practice_build.cleared enable row level security;`,
    );
    if (plan.fresh) {
      gone = await clearPractice(client, plan);
      // A change that makes practice fresh still may not forget which files are main's.
      await client.query(
        "delete from practice_build.migrations where not (on_main and $1)",
        [Boolean(change)],
      );
    }
    await client.query(
      "insert into practice_build.things select pg_catalog.unnest($1::text[]) on conflict do nothing",
      [made],
    );
    // This mark stays for good, so becoming staging clears the records once and never again.
    if (plan.staging && !plan.cleared)
      await client.query("insert into practice_build.cleared select now()");
    if (plan.fresh) {
      await runMigrations(client, { waiting: plan.waiting, onMain: !change });
      await keepParts(client, { whole: plan.whole, change });
      await people();
    }
  });
  if (plan.fresh) return gone;
  await applyMigrations(client, root, {
    toolUrl,
    migrations,
    waiting: plan.waiting,
    app: "practice",
    onMain: !change,
  });
  await keepParts(client, { whole: plan.whole, change });
  await together(client, people);
  return gone;
}

// A file that never ran can still be corrected. Never take a new hash for one that ran.
async function noteFiles(client, { waiting, app, onMain }) {
  for (const { version, hash } of waiting)
    await client.query(
      `insert into ${app}_build.migrations as kept (version, hash, on_main) values ($1, $2, $3)
       on conflict (version) do update set hash = excluded.hash, on_main = kept.on_main or excluded.on_main`,
      [version, hash, onMain],
    );
}

// The build records the intended file first. Only Supabase's separate history marks it applied.
export async function applyMigrations(
  client,
  root,
  { toolUrl, migrations, waiting, app, onMain },
) {
  await noteFiles(client, { waiting, app, onMain });
  const pushed =
    !waiting.length ||
    runSupabase(
      root,
      "db",
      "push",
      "--db-url",
      toolUrl,
      "--include-all",
      "--yes",
    );
  const applied = await appliedVersions(client);
  for (const { version, hash } of migrations)
    if (applied.includes(version)) {
      const noted = await client.query(
        `update ${app}_build.migrations set on_main = on_main or $3
         where version = $1 and hash = $2`,
        [version, hash, onMain],
      );
      if (!noted.rowCount)
        throw new Error("The migration file could not be confirmed.");
    }
  if (!pushed || migrations.some(({ version }) => !applied.includes(version)))
    throw new Error("The migrations were not all applied.");
}

// The person who runs this app: member A on practice, and LIVE_OWNER_EMAIL on live. An Everyday live
// app has nobody without it. Only a coach's live app has a door. It starts shut, and later builds
// leave it alone.
export async function setOwner(client, email, { door = false } = {}) {
  await client.query(
    `insert into public.app_owner as now (email, has_door, door_open) values ($1, $2, not $2)
     on conflict (only_one) do update set email = excluded.email, has_door = excluded.has_door,
       door_open = case when now.has_door and excluded.has_door then now.door_open else excluded.door_open end`,
    [email, door],
  );
}

// Run it in a transaction.
export async function makeMembers(client, emails, password) {
  await client.query(
    "create extension if not exists pgcrypto with schema extensions",
  );
  for (const email of emails) {
    const found = await client.query(
      "select id, encrypted_password = extensions.crypt($2, encrypted_password) as same from auth.users where email = $1 and not is_sso_user",
      [email, password],
    );
    let id = found.rows[0]?.id;
    if (!id) {
      const made = await client.query(
        `insert into auth.users (
             instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
             raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
             confirmation_token, recovery_token, email_change, email_change_token_new,
             email_change_token_current, phone_change, phone_change_token, reauthentication_token
           ) values (
             '00000000-0000-0000-0000-000000000000', pg_catalog.gen_random_uuid(), 'authenticated', 'authenticated', $1,
             extensions.crypt($2, extensions.gen_salt('bf', 10)), pg_catalog.now(),
             '{"provider":"email","providers":["email"]}', '{}', pg_catalog.now(), pg_catalog.now(),
             '', '', '', '', '', '', '', ''
           ) returning id`,
        [email, password],
      );
      id = made.rows[0].id;
    } else {
      await client.query(
        "update auth.users set email_confirmed_at = coalesce(email_confirmed_at, pg_catalog.now()), banned_until = null, deleted_at = null where id = $1",
        [id],
      );
      if (!found.rows[0].same) {
        // A new practice password signs everyone out who used the old one.
        await client.query(
          "update auth.users set encrypted_password = extensions.crypt($2, extensions.gen_salt('bf', 10)), updated_at = pg_catalog.now() where id = $1",
          [id, password],
        );
        await client.query("delete from auth.sessions where user_id = $1", [
          id,
        ]);
      }
    }
    await client.query(
      `insert into auth.identities (id, provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
         select pg_catalog.gen_random_uuid(), $1::uuid::text, $1::uuid,
           pg_catalog.jsonb_build_object('sub', $1::uuid::text, 'email', $2::text, 'email_verified', true),
           'email', pg_catalog.now(), pg_catalog.now(), pg_catalog.now()
         where not exists (select from auth.identities where user_id = $1::uuid and provider = 'email')`,
      [id, email],
    );
  }
}
