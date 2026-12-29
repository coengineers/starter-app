// The live database holds real people's records. It is never cleared or made again, and it only
// takes changes that add.
import {
  appliedVersions,
  applyMigrations,
  fetchTool,
  mustBeNew,
  trial,
} from "./database.mjs";
import { altered, holds, holdsRecords, partsOf } from "./parts.mjs";
import { opensNothingOld } from "./reach.mjs";
import { Stop } from "./stop.mjs";

export async function compareLive(client, migrations) {
  const { rows } = await client.query(
    `select pg_catalog.to_regclass('live_build.migrations') is not null as live,
       pg_catalog.to_regclass('live_build.finished') is not null as finished,
       pg_catalog.to_regclass('practice_build.migrations') is not null as practice`,
  );
  if (rows[0].practice)
    throw new Stop(
      "LIVE_DATABASE_URL is your practice project. Nothing was changed. Make a new Supabase project called live and use its address.",
    );
  if (!rows[0].live) {
    await mustBeNew(client, "live");
    return { first: true, fresh: false, waiting: migrations };
  }
  const applied = await appliedVersions(client);
  const kept = await client.query(
    "select version, hash from live_build.migrations",
  );
  const code = new Map(migrations.map((one) => [one.version, one.hash]));
  const intended = new Map(kept.rows.map((one) => [one.version, one.hash]));
  if (
    applied.some(
      (version) =>
        !code.has(version) || intended.get(version) !== code.get(version),
    )
  )
    throw new Stop(
      "This version is missing a database change that your live app already has. Your live database was not changed. To go back a version, press Rollback in Cloudflare. Then paste this line to your assistant and ask what to try next.",
    );
  return {
    // A build counts as the first until one has finished. The app has never run by then, so nothing
    // in there is old, unless somebody's record is.
    first: !rows[0].finished && !(await holdsRecords(client)),
    fresh: false,
    waiting: migrations.filter(({ version }) => !applied.includes(version)),
  };
}

// Stops if anything that is there now would change, go or be opened. Gives back the tables the change touches.
async function onlyAdds(client, before) {
  // A lock stronger than reading is held on each table that was written to or altered.
  const locked = await client.query(
    `select distinct pg_catalog.format('%I.%I', n.nspname, c.relname) as name
     from pg_catalog.pg_locks l
     join pg_catalog.pg_class c on c.oid = l.relation
     join pg_catalog.pg_namespace n on n.oid = c.relnamespace
     where l.pid = pg_catalog.pg_backend_pid() and l.mode not in ('AccessShareLock', 'RowShareLock')
       and l.database = (select oid from pg_catalog.pg_database where datname = pg_catalog.current_database())`,
  );
  const now = await partsOf(client);
  const changed = await altered(client, before, now);
  if (changed.length)
    throw new Stop(
      `This change does more than add. It alters or takes away ${changed.join(", ")}. Your live database was not changed. Ask your assistant to leave that part as it is.`,
    );
  await opensNothingOld(client, { old: before.parts, now, strict: true });
  return {
    touched: locked.rows
      .map(({ name }) => name)
      .filter((name) => before.tables.some((table) => table.name === name)),
  };
}

// On the first build nothing is old, so only what holds at every stage is looked at.
const firstBuild = async (client) =>
  opensNothingOld(client, {
    old: new Map(),
    now: await partsOf(client),
    strict: false,
  });
export function liveTrial(client, plan) {
  if (plan.first) return trial(client, plan, { after: firstBuild });
  if (!plan.waiting.length) return trial(client, plan);
  return trial(client, plan, { before: holds, after: onlyAdds });
}

export async function keepLive(
  client,
  root,
  { toolUrl, migrations, plan, touched = [] },
) {
  await client.query("begin");
  try {
    await client.query(
      `create schema if not exists live_build;
       create table if not exists live_build.migrations (version text primary key, hash text not null, on_main boolean not null);
       alter table live_build.migrations enable row level security;`,
    );
    // One copy, from just before this change. An older one would keep people who have since left.
    if (touched.length) {
      await client.query(
        "drop schema if exists live_copies cascade; create schema live_copies",
      );
      for (const name of touched) {
        const { rows } = await client.query(
          "select pg_catalog.quote_ident(pg_catalog.replace($1, '.', '_')) as copy",
          [name.replaceAll('"', "")],
        );
        await client.query(
          `create table live_copies.${rows[0].copy} as table ${name};
           alter table live_copies.${rows[0].copy} enable row level security;`,
        );
      }
    }
    await client.query("commit");
  } catch (error) {
    await client.query("rollback").catch(() => {});
    throw error;
  }
  await applyMigrations(client, root, {
    toolUrl,
    migrations,
    waiting: plan.waiting,
    app: "live",
    onMain: true,
  });
}

// The mark that the first build got all the way to the end. It stays for good.
export async function finishLive(client) {
  await client.query(
    `create table if not exists live_build.finished (at timestamptz primary key default pg_catalog.now());
     alter table live_build.finished enable row level security;
     insert into live_build.finished select pg_catalog.now() where not exists (select from live_build.finished);`,
  );
}
