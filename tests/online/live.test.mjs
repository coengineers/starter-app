// Builds a live copy on a real Supabase database, the one the checks start, then runs the app with
// the settings that build wrote.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import {
  chmodSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, before, test } from "node:test";
import { createClient } from "@supabase/supabase-js";
import pg from "pg";
import { commandOutput, supabaseCommand } from "../../scripts/local-tools.mjs";
import { prepare } from "../../scripts/online/prepare.mjs";
import { readMigrations } from "../../scripts/online/database.mjs";
import { compareLive, liveTrial } from "../../scripts/online/live.mjs";
import { Stop } from "../../scripts/online/stop.mjs";
import { emptyProject } from "../support/empty-project.mjs";

const url = "postgresql://postgres:postgres@127.0.0.1:58322/postgres";
const apiUrl = "http://127.0.0.1:58321";
const words = "invented-words-for-checks";
const status = JSON.parse(
  commandOutput(supabaseCommand(), "status", "-o", "json") ?? "{}",
);
const publishable = status.PUBLISHABLE_KEY;
assert.ok(publishable, "Start the local database and try again.");
const env = {
  WORKERS_CI_BRANCH: "live",
  LIVE_DATABASE_URL: url,
  LIVE_PUBLISHABLE_KEY: publishable,
  LIVE_SECRET_KEY: status.SECRET_KEY,
  LIVE_OWNER_EMAIL: "Owner@example.test",
};
const db = new pg.Client({ connectionString: url });
const root = mkdtempSync(join(tmpdir(), "live-"));
const migrations = join(root, "supabase/migrations");
const said = [];
const add = (name, sql) => writeFileSync(join(migrations, name), sql);
const remove = (name) => rmSync(join(migrations, name));
const readFile = (name) => readFileSync(join(root, name), "utf8");
const settings = () => JSON.parse(readFile("wrangler.jsonc"));

// The checks' Supabase lets anyone sign up. This says what a learner's says once that is turned off.
const realFetch = globalThis.fetch;
const signUpsAre = (on, confirm) => {
  globalThis.fetch = async (address, ...rest) => {
    const response = await realFetch(address, ...rest);
    return String(address).endsWith("/auth/v1/settings") && response.ok
      ? Response.json({
          ...(await response.json()),
          disable_signup: !on,
          ...(confirm !== undefined && { mailer_autoconfirm: !confirm }),
        })
      : response;
  };
};
const build = (course = "coach", more = {}, confirm = undefined) => {
  signUpsAre(course === "everyday", confirm);
  // Each build in Cloudflare starts from the files as they are in GitHub, with the name a learner
  // gave their app.
  writeFileSync(
    join(root, "wrangler.jsonc"),
    readFileSync("wrangler.jsonc", "utf8").replace(
      /"name": "[^"]*"/,
      '"name": "club"',
    ),
  );
  cpSync("apps/web/index.html", join(root, "apps/web/index.html"));
  writeFileSync(
    join(root, "online.json"),
    JSON.stringify({ course, stage: "staging", address: null }),
  );
  return prepare({
    env: { ...env, ...more },
    root,
    say: (line) => said.push(line),
  });
};
const member = () =>
  createClient(apiUrl, publishable, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
const admin = createClient(apiUrl, status.SECRET_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});
async function signIn(email, password = words) {
  const client = member();
  const { data, error } = await client.auth.signInWithPassword({
    email,
    password,
  });
  return { client, error, token: data.session?.access_token };
}
// Somebody added by hand in Supabase, as the coach adds themselves.
async function addByHand(email) {
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password: words,
    email_confirm: true,
  });
  assert.equal(error, null);
  return data.user.id;
}
async function picture() {
  const { rows } = await db.query(`
    select 'column' as what, table_schema || '.' || table_name || '.' || column_name || ' ' || data_type || ' ' || is_nullable as detail
      from information_schema.columns where table_schema in ('public', 'live_build', 'live_copies')
    union all select 'migration', version from supabase_migrations.schema_migrations
    union all select 'person', id || email from auth.users
    union all select 'profile', id || display_name from public.profiles
    order by 1, 2`);
  return rows;
}
async function stops(sql, expected) {
  const earlier = await picture();
  add("29990201000000_change.sql", sql);
  try {
    await assert.rejects(build(), (error) => {
      assert.ok(error instanceof Stop, "only a Stop may be printed");
      assert.match(error.message, expected);
      return true;
    });
  } finally {
    remove("29990201000000_change.sql");
  }
  assert.deepEqual(await picture(), earlier);
}

before(async () => {
  for (const name of ["supabase", "apps/web/index.html"])
    cpSync(name, join(root, name), {
      recursive: true,
      filter: (path) => !path.includes(".temp"),
    });
  await db.connect();
});
after(async () => {
  globalThis.fetch = realFetch;
  // Leaves the database as this app's own migrations make it, ready for the browser checks.
  for (const name of readdirSync(migrations))
    if (name.startsWith("2999")) remove(name);
  try {
    await emptyProject(db);
    await build();
    await db.query("drop schema if exists live_build, live_copies cascade");
  } finally {
    await db.end();
    rmSync(root, { recursive: true, force: true });
  }
});

test("the practice project can't become the live one", async () => {
  await db.query(
    `create schema if not exists practice_build;
     create table if not exists practice_build.migrations (version text primary key, hash text)`,
  );
  await assert.rejects(build(), /LIVE_DATABASE_URL is your practice project/);
});

test("a database that already holds something is left alone", async () => {
  await db.query("drop schema practice_build cascade");
  await assert.rejects(build(), /already holds something else/);
});

// The first live build, stopped at each step where it can stop. The tool that applies migrations is
// fetched with npx, so a stand-in for npx stops it on purpose.
const early = "29990101000000_early.sql";
const late = "29990102000000_late.sql";
const standIn = join(root, "stand-in");
const realPath = process.env.PATH;
const realNpx = execFileSync("which", ["npx"], { encoding: "utf8" }).trim();
async function stoppedBuild(script, expected = /only part ready/) {
  mkdirSync(standIn, { recursive: true });
  writeFileSync(
    join(standIn, "npx"),
    `#!/bin/bash\npush() { "${realNpx}" "$@"; }\n${script}\n`,
  );
  chmodSync(join(standIn, "npx"), 0o755);
  process.env.PATH = standIn + ":" + realPath;
  try {
    await assert.rejects(build(), (error) => {
      assert.ok(error instanceof Stop);
      assert.match(error.message, expected);
      return true;
    });
  } finally {
    process.env.PATH = realPath;
  }
}
const onPush = (then) =>
  `case " $* " in *" push "*) ${then};; *) push "$@"; exit $?;; esac`;
// Applies the first few, then stops.
const pushOnly = (count) =>
  onPush(
    `mkdir later; ls supabase/migrations/*.sql | tail -n +${count + 1} | while read -r one; do mv "$one" later/; done
     push "$@"; mv later/* supabase/migrations/; rmdir later; exit 1`,
  );
// Applies them all, then something in the database stops what comes next.
const pushThen = (sql) => {
  writeFileSync(
    join(root, "then.mjs"),
    `import pg from ${JSON.stringify(import.meta.resolve("pg"))};
     const db = new pg.Client({ connectionString: ${JSON.stringify(url)} });
     await db.connect(); await db.query(${JSON.stringify(sql)}); await db.end();`,
  );
  return onPush(
    `push "$@" && "${process.execPath}" "${join(root, "then.mjs")}"; exit $?`,
  );
};
const block = (table) =>
  `create function live_build.stop() returns trigger language plpgsql as 'begin raise exception ''stopped''; end';
   create trigger stop before insert or update on ${table} for each row execute function live_build.stop()`;
const unblock = `drop function if exists live_build.stop() cascade; drop type if exists live_build.finished`;

// What practice allowed goes into the first build, even when part of it is already there.
function addFirst() {
  add(
    early,
    `create table public.early_notes (id uuid primary key default gen_random_uuid(), member_id uuid references auth.users(id) on delete cascade, words text);
     alter table public.early_notes enable row level security;
     create policy own_notes on public.early_notes for all to authenticated using ((select auth.uid()) = member_id) with check ((select auth.uid()) = member_id);
     insert into public.early_notes (words) values ('An example');`,
  );
  add(
    late,
    `alter table public.early_notes rename words to text;
     alter table public.early_notes add column buddy_id uuid references auth.users(id) on delete cascade;
     create policy buddy_reads on public.early_notes for select to authenticated using ((select auth.uid()) = buddy_id);
     create function public.starter_test_words() returns setof text language sql security definer set search_path = '' as 'select text from public.early_notes where member_id = (select auth.uid())';
     grant execute on function public.starter_test_words() to authenticated;`,
  );
}
async function isFinished() {
  const { rows } = await db.query(
    `select (select count(*)::int from supabase_migrations.schema_migrations) as applied,
       (select count(*)::int from live_build.migrations) as noted,
       (select count(*)::int from live_build.finished) as finished,
       (select email from public.app_owner) as owner,
       exists (select from pg_policies where policyname = 'buddy_reads') as buddy`,
  );
  const all = readMigrations(root).length;
  assert.deepEqual(rows[0], {
    applied: all,
    noted: all,
    finished: 1,
    owner: env.LIVE_OWNER_EMAIL,
    buddy: true,
  });
}
const steps = {
  "before the tool is fetched": () => ["exit 1", /couldn't fetch a tool/],
  "before any database change": () => [onPush("exit 1")],
  ...Object.fromEntries(
    readdirSync("supabase/migrations").map((_, index) => [
      `after database change ${index + 1}`,
      () => [pushOnly(index + 1)],
    ]),
  ),
  "before the last database change": () => [
    pushOnly(readMigrations(root).length - 1),
  ],
  "before the changes are written down": () => [
    pushThen(block("live_build.migrations")),
  ],
  "before the owner is set": () => [pushThen(block("public.app_owner"))],
  "before it is marked as finished": () => [
    pushThen("create type live_build.finished as enum ()"),
  ],
};
for (const [step, how] of Object.entries(steps))
  test(`the first live build stops ${step}, and Retry finishes it`, async () => {
    await emptyProject(db);
    addFirst();
    try {
      await stoppedBuild(...how());
      if (!step.includes("tool")) await db.query(unblock);
      // They may have added themselves in Supabase while they waited.
      await addByHand("owner@example.test");
      await build();
      await isFinished();
      const earlier = await picture();
      await build();
      assert.deepEqual(await picture(), earlier);
    } finally {
      remove(early);
      remove(late);
    }
  });

test("Retry cannot record an edited file after Supabase ran the original", async () => {
  await emptyProject(db);
  addFirst();
  const original = readFileSync(join(migrations, late), "utf8");
  try {
    await stoppedBuild(pushThen(block("live_build.migrations")));
    await db.query(unblock);
    const earlier = await picture();
    add(late, original + "\n-- edited after the interrupted build");
    await assert.rejects(build(), /missing a database change/);
    assert.deepEqual(await picture(), earlier);
    add(late, original);
    await build();
    await isFinished();
  } finally {
    remove(early);
    remove(late);
  }
});

test("a live app that holds a person's record is never treated as empty", async () => {
  await emptyProject(db);
  addFirst();
  try {
    // Part way, with somebody's record or file in it.
    await stoppedBuild(pushOnly(readMigrations(root).length - 1));
    const id = await addByHand("kept@example.test");
    await db.query(
      "select set_config('storage.allow_delete_query', 'true', false)",
    );
    for (const [put, take] of [
      [
        "insert into public.early_notes (member_id, words) values ($1, 'mine')",
        "delete from public.early_notes where member_id = $1",
      ],
      [
        "insert into storage.objects (bucket_id, name) values ('private-files', $1::text || '/a.txt')",
        "delete from storage.objects where starts_with(name, $1::text)",
      ],
    ]) {
      await db.query(put, [id]);
      const earlier = await picture();
      await assert.rejects(build(), /does more than add/);
      assert.deepEqual(await picture(), earlier);
      await db.query(take, [id]);
    }
    await db.query("reset storage.allow_delete_query");
    await build();
    await isFinished();
    // Finished once, it is live for good, even with nobody in it.
    await db.query("delete from auth.users where email like '%@example.test'");
    await stops(
      "create policy everyone on public.early_notes for select to authenticated using ((select auth.uid()) is not null)",
      /^early_notes is already in your app/,
    );
  } finally {
    remove(early);
    remove(late);
  }
});

test("an Everyday live app lets people join, and only a confirmed email can run it", async () => {
  await emptyProject(db);
  const owner = async () =>
    (await db.query("select email, has_door, door_open from public.app_owner"))
      .rows;
  const nobody = [{ email: null, has_door: false, door_open: true }];
  const learner = [{ ...nobody[0], email: env.LIVE_OWNER_EMAIL }];

  await build("everyday", {}, true);
  const { vars } = settings();
  assert.equal(vars.APP_ENV, "live");
  assert.equal(vars.APP_SIGN_UP, true);
  assert.doesNotMatch(readFile("apps/web/index.html"), /noindex/);
  assert.deepEqual(await owner(), learner);

  // A stranger can type the learner's email. Until it is confirmed, it opens nothing.
  const id = await addByHand("owner@example.test");
  const runs = async (confirmed) => {
    await db.query(
      "update auth.users set email_confirmed_at = case when $2 then now() end where id = $1",
      [id, confirmed],
    );
    await db.query("begin");
    try {
      await db.query("select set_config('request.jwt.claims', $1, true)", [
        JSON.stringify({ sub: id, role: "authenticated" }),
      ]);
      await db.query("set local role authenticated");
      return (await db.query("select public.is_owner() as yes")).rows[0].yes;
    } finally {
      await db.query("rollback");
    }
  };
  assert.equal(await runs(false), false);
  assert.equal(await runs(true), true);

  // With Confirm email off, an email proves nothing, so nobody runs it.
  said.length = 0;
  await build("everyday", {}, false);
  assert.deepEqual(await owner(), nobody);
  // A stranger may have joined with that email already, so they check the account is theirs first.
  assert.match(
    said.join("\n"),
    /Confirm email.*sign back in with your own password.*Retry build/,
  );
  assert.equal(await runs(true), false);

  // The email is a choice. Without it the app still goes live.
  await build("everyday", { LIVE_OWNER_EMAIL: "" }, true);
  assert.deepEqual(await owner(), nobody);
});

test("someone saving at that moment doesn't stop a change that only adds", async () => {
  await emptyProject(db);
  await build();
  const id = await addByHand("saving@example.test");
  await db.query(
    "insert into public.profiles (id, display_name) values ($1, 'Before')",
    [id],
  );
  const name = "29990201000000_change.sql";
  const other = new pg.Client({ connectionString: url });
  await other.connect();
  try {
    // The trial takes its snapshot, makes the table and then waits for the saver.
    await other.query("select pg_advisory_lock($1::bigint)", [db.processID]);
    add(
      name,
      `create table public.extra (id int);
      alter table public.extra enable row level security;
      select pg_advisory_xact_lock(${db.processID}::bigint)`,
    );
    const plan = await compareLive(db, readMigrations(root));
    async function save() {
      try {
        const until = Date.now() + 15_000;
        for (;;) {
          const { rows } = await other.query(
            "select pg_backend_pid() = any(pg_blocking_pids($1)) as waiting",
            [db.processID],
          );
          if (rows[0].waiting) break;
          assert.ok(Date.now() < until, "The trial never reached the lock.");
          await new Promise((done) => setTimeout(done, 10));
        }
        const saved = await other.query(
          `update public.profiles set display_name = 'After' where id = $1
           and pg_backend_pid() = any(pg_blocking_pids($2))`,
          [id, db.processID],
        );
        assert.equal(saved.rowCount, 1);
      } finally {
        await other.query("select pg_advisory_unlock($1::bigint)", [
          db.processID,
        ]);
      }
    }
    const results = await Promise.allSettled([liveTrial(db, plan), save()]);
    for (const result of results)
      if (result.status === "rejected") throw result.reason;
    const saved = await db.query(
      "select display_name from public.profiles where id = $1",
      [id],
    );
    assert.equal(saved.rows[0].display_name, "After");
  } finally {
    await other.end();
    remove(name);
  }
});

test("a coach's live app has no practice members and gives away no value", async () => {
  await emptyProject(db);
  said.length = 0;
  await build();
  const { vars, name, previews } = settings();
  assert.deepEqual(vars, {
    APP_ENV: "live",
    APP_COURSE: "coach",
    APP_ORIGIN: null,
    APP_SIGN_UP: false,
    APP_MISSING: [],
    APP_KEYS: ["SUPABASE_SECRET_KEY"],
    SUPABASE_URL: apiUrl,
    SUPABASE_PUBLISHABLE_KEY: publishable,
  });
  assert.equal(name, "club-live");
  assert.equal(previews, undefined);
  assert.match(readFile("apps/web/index.html"), /noindex/);
  assert.deepEqual(JSON.parse(readFile(".online/secrets.json")), {
    SUPABASE_SECRET_KEY: status.SECRET_KEY,
  });
  const people = await db.query("select from auth.users");
  assert.equal(people.rowCount, 0);
  const log = said.join("\n");
  for (const value of ["postgres:postgres", publishable, status.SECRET_KEY])
    assert.ok(
      !log.includes(value) && !readFile("wrangler.jsonc").includes(url),
    );
});

test("a change that adds is kept, and the tables it touches are copied first", async () => {
  const id = await addByHand("kept@example.test");
  await db.query("insert into public.profiles values ($1, 'Kept')", [id]);
  add(
    "29990101000000_notes.sql",
    `alter table public.profiles add column starter_test_colour text;
     create table public.starter_test_notes (id uuid primary key default gen_random_uuid(), member_id uuid references public.profiles(id), words text);
     alter table public.starter_test_notes enable row level security;
     insert into public.starter_test_notes (words) values ('one'), ('two');
     update public.starter_test_notes set words = 'three' where words = 'two';
     delete from public.starter_test_notes;`,
  );
  await build();
  const copy = await db.query("select * from live_copies.public_profiles");
  assert.deepEqual(
    copy.rows.map((row) => [row.display_name, "starter_test_colour" in row]),
    [["Kept", false]],
  );
  const { client } = await signIn("kept@example.test");
  assert.ok(
    (await client.schema("live_copies").from("public_profiles").select()).error,
  );
  const reach = await db.query(
    "select has_schema_privilege('authenticated', 'live_copies', 'usage') or has_schema_privilege('anon', 'live_copies', 'usage') as yes",
  );
  assert.equal(reach.rows[0].yes, false);

  // More records in a table that is already there are fine too.
  add(
    "29990102000000_more.sql",
    `insert into public.starter_test_notes (words) values ('one'), ('one');
     create policy owner_reads on public.starter_test_notes for select to authenticated using ((select public.is_owner()));
     grant select on public.starter_test_notes to authenticated;
     create policy app_reads on public.starter_test_notes for select to service_role using (true);
     create policy starter_test_profile_delete on public.profiles for delete to authenticated using ((select auth.uid()) = id and (select public.still_in()));
     grant delete on public.profiles to authenticated;
     create policy starter_test_file_update on storage.objects for update to authenticated using (bucket_id = 'private-files' and (storage.foldername(name))[1] = (select auth.uid()::text));
     create function public.starter_test_named() returns boolean language sql stable security definer set search_path = '' as 'select exists (select from public.profiles where id = (select auth.uid()))';
     grant execute on function public.starter_test_named() to authenticated;
     create policy paid on public.starter_test_notes as restrictive for select to authenticated using (true);
     create function public.starter_test_paid() returns boolean language sql stable set search_path = '' as 'select true';
     grant execute on function public.starter_test_paid() to authenticated;
     insert into storage.buckets (id, name) values ('starter-test-paid-files', 'starter-test-paid-files');
     create policy starter_test_paid_files on storage.objects for select to authenticated using (bucket_id = 'starter-test-paid-files' and (select public.starter_test_paid()));`,
  );
  // The build keeps its own notes beside its list of migrations, such as where Stripe sends messages.
  await db.query(
    "create table live_build.stripe_messages (id text); insert into live_build.stripe_messages values ('one')",
  );
  await build();
  const kept = await db.query("select from live_build.stripe_messages");
  assert.equal(kept.rowCount, 1);
  const notes = await db.query("select from public.starter_test_notes");
  assert.equal(notes.rowCount, 2);
});

for (const [name, sql] of [
  [
    "takes a column away",
    "alter table public.profiles drop column starter_test_colour",
  ],
  [
    "renames a column",
    "alter table public.profiles rename starter_test_colour to shade",
  ],
  [
    "renames a table",
    "alter table public.starter_test_notes rename to old_notes",
  ],
  ["takes a table away", "drop table public.starter_test_notes"],
  [
    "changes what a column holds",
    "alter table public.profiles alter column display_name type varchar(80)",
  ],
  [
    "makes a column strict",
    "update public.profiles set starter_test_colour = ''; alter table public.profiles alter column starter_test_colour set not null",
  ],
  ["rewrites records", "update public.profiles set display_name = 'Lost'"],
  ["deletes records", "delete from public.profiles"],
  ["empties a table", "truncate public.profiles cascade"],
  [
    "takes a column away and makes it again",
    "alter table public.profiles drop column display_name; alter table public.profiles add column display_name text not null default ''",
  ],
  [
    "empties a column and keeps its type",
    "alter table public.profiles alter column display_name type text using ''",
  ],
  [
    "loses a record while moving them",
    "create table public.spare as select * from public.starter_test_notes limit 1; alter table public.spare enable row level security; truncate public.starter_test_notes; insert into public.starter_test_notes select * from public.spare",
  ],
  ["lets one email hold two links", "drop index public.one_link_each"],
  ["takes a rule away", "drop policy own_profile_read on public.profiles"],
  [
    "makes a rule again so members see each other",
    "drop policy own_profile_read on public.profiles; create policy own_profile_read on public.profiles for select to authenticated using (true)",
  ],
  [
    "opens everyone's files to members",
    "alter policy own_file_read on storage.objects using (bucket_id = 'private-files')",
  ],
  ["takes a function away", "drop function public.set_door(boolean)"],
  [
    "makes everyone the owner",
    "create or replace function public.is_owner() returns boolean language sql stable security definer set search_path = '' as 'select true'",
  ],
  [
    "lets records outlive their person",
    "alter table public.profiles drop constraint profiles_id_fkey",
  ],
  [
    "takes a default away",
    "alter table public.profiles alter column display_name drop default",
  ],
  [
    "stops members saving",
    "revoke insert on public.profiles from authenticated",
  ],
  ["deletes people", "delete from auth.users"],
])
  test(`live stops, unchanged, when a change ${name}`, () =>
    stops(sql, /does more than add/));

const profilesRule = (rule) =>
  `create policy new_rule on public.profiles for select to authenticated using (${rule})`;
const askMe = "(select auth.uid())";
const share =
  /^\w+ is already in your app, and this change adds a way into it\. The build can't be sure that each person's records stay private, so nothing was changed\. To share, let each person press Share: that puts only what they choose in a new table\. /;
for (const [name, sql, expected] of [
  ["everyone", profilesRule("true"), share],
  ["anyone signed in", profilesRule(`${askMe} is not null`), share],
  [
    "anyone through the door",
    profilesRule(
      "(select public.door_is_open()) or (select public.is_owner())",
    ),
    share,
  ],
  [
    "a buddy",
    `alter table public.profiles add column starter_test_buddy_id uuid references auth.users(id); ${profilesRule(`${askMe} = starter_test_buddy_id`)}`,
    share,
  ],
  [
    "whoever they share with",
    `alter table public.profiles add column starter_test_shared boolean not null default false; ${profilesRule(`${askMe} = id or starter_test_shared`)}`,
    share,
  ],
  [
    "anyone who saved something",
    profilesRule(
      `exists (select from public.starter_test_notes where member_id = ${askMe})`,
    ),
    share,
  ],
  // Honest, but not the plainest kind. The words have to be true of these as well.
  [
    "themselves or the owner",
    profilesRule(`(select public.is_owner()) or ${askMe} = id`),
    share,
  ],
  [
    "members, to a column that was closed",
    "grant select (email) on public.app_owner to authenticated",
    share,
  ],
  [
    "members, to a function that was closed",
    "grant execute on function public.files_of(uuid) to authenticated",
    /use the function files_of\(uuid\)/,
  ],
  [
    "members, to a function that goes round the rules",
    "create function public.starter_test_all_names() returns setof text language sql security definer set search_path = '' as 'select display_name from public.profiles where (select auth.uid()) is not null'; grant execute on function public.starter_test_all_names() to authenticated",
    /use the function starter_test_all_names\(\)/,
  ],
  [
    "each other's files",
    `create policy new_rule on storage.objects for select to authenticated using (bucket_id = 'private-files' and ${askMe} is not null)`,
    /reach people's files/,
  ],
  [
    "Supabase's own list of people",
    "create policy new_rule on auth.users for select to authenticated using (true)",
    /opens auth\.users, which Supabase looks after/,
  ],
  [
    "Supabase's own list of people, by a grant",
    "grant select (id, email) on auth.users to authenticated",
    /opens auth\.users, which Supabase looks after/,
  ],
  [
    "Supabase's list of file stores",
    "create policy new_rule on storage.buckets for all to authenticated using (true) with check (true)",
    /opens storage\.buckets, which Supabase looks after/,
  ],
  [
    "a new table over an old one",
    `create table public.everything (words text); alter table public.everything enable row level security;
     create policy new_rule on public.everything for select to authenticated using (true); grant select on public.everything to authenticated;
     alter table public.starter_test_notes inherit public.everything`,
    /puts a new table over starter_test_notes/,
  ],
])
  test(`live stops, unchanged, when a change opens what is there to ${name}`, () =>
    stops(sql, expected));

test("live stops, unchanged, when a change isn't safe", () =>
  stops("create table public.open_notes (id int)", /row-level security off/));

test("live is never made again when a migration is missing or edited", async () => {
  const file = "29990101000000_notes.sql";
  const sql = readFileSync(join(migrations, file));
  const earlier = await picture();
  remove(file);
  await assert.rejects(build(), /missing a database change/);
  add(file, sql + "\n-- edited");
  await assert.rejects(build(), /missing a database change/);
  add(file, sql);
  await build();
  assert.deepEqual(await picture(), earlier);
});

test("a key from another project is refused", async () => {
  const wrong = "sb_secret_" + "a1B2".repeat(6);
  await assert.rejects(
    build("coach", { LIVE_SECRET_KEY: wrong }),
    /LIVE_SECRET_KEY and LIVE_DATABASE_URL are from different/,
  );
});

test("the door and joining by a link", async (t) => {
  await build();
  const address = "http://127.0.0.1:8790";
  // The settings that build wrote, with only the paths made whole.
  const { assets: _, ...config } = settings();
  config.main = resolve(config.main);
  writeFileSync(join(root, "wrangler.jsonc"), JSON.stringify(config));
  const keys = JSON.parse(readFile(".online/secrets.json"));
  writeFileSync(
    join(root, ".dev.vars"),
    Object.entries(keys)
      .map(([name, value]) => `${name}="${value}"\n`)
      .join(""),
    { mode: 0o600 },
  );
  const app = spawn(
    "npx",
    [
      "wrangler",
      "dev",
      "--local",
      "--port",
      "8790",
      "--config",
      join(root, "wrangler.jsonc"),
    ],
    { stdio: "ignore", detached: true },
  );
  t.after(() => process.kill(-app.pid));
  for (let tries = 0; ; tries++) {
    if ((await realFetch(address + "/api/health").catch(() => null))?.ok) break;
    assert.ok(tries < 60, "The app didn't start.");
    await new Promise((done) => setTimeout(done, 1000));
  }
  const call = async (path, token, method = "GET", body) => {
    const response = await realFetch(address + "/api" + path, {
      method,
      headers: {
        ...(token && { Authorization: "Bearer " + token }),
        "Content-Type": "application/json",
      },
      ...(body && { body: JSON.stringify(body) }),
    });
    return { status: response.status, body: await response.json() };
  };
  const closed = "This app is closed for now. Ask the person who runs it.";
  const invite = async (email) => {
    const answer = await call("/people", owner, "POST", { email });
    assert.equal(answer.status, 201);
    const link = new URL(answer.body.link);
    assert.equal(link.origin + link.pathname, address + "/join");
    return link.hash.slice(1);
  };
  const join_ = (link, email, password = words) =>
    call("/people/join", null, "POST", { link, email, password });
  const statusOf = async (email) =>
    (await call("/people", owner)).body.find((one) => one.email === email)
      ?.status;

  await addByHand("owner@example.test");
  await addByHand("added@example.test");
  const owner = (await signIn("owner@example.test")).token;
  const added = (await signIn("added@example.test")).token;

  // It starts shut.
  assert.deepEqual((await call("/me", owner)).body, {
    owner: true,
    closed: false,
    door: false,
  });
  assert.equal((await call("/files", owner)).status, 200);
  assert.equal((await call("/me", added)).body.closed, true);
  for (const path of ["/files", "/people", "/trpc/profile"])
    assert.deepEqual(await call(path, added), {
      status: 403,
      body: { error: closed },
    });

  // One link, one person, once.
  const link = await invite("Colleague@Example.test");
  const kept = await db.query("select link_hash from public.people_links");
  assert.ok(!kept.rows.some((row) => row.link_hash.includes(link)));
  assert.equal((await join_(link, "someone@example.test")).status, 403);
  const cut = await join_(link.slice(0, 20), "colleague@example.test");
  assert.match(cut.body.error, /This link doesn't work/);
  assert.equal(
    (await join_(link, "colleague@example.test", "short")).status,
    400,
  );
  const together = await Promise.all([
    join_(link, "colleague@example.test"),
    join_(link, "colleague@example.test"),
  ]);
  assert.deepEqual(together.map((one) => one.status).sort(), [201, 403]);
  assert.equal((await join_(link, "colleague@example.test")).status, 403);
  assert.equal(await statusOf("colleague@example.test"), "in");
  assert.equal(
    (await call("/people", owner, "POST", { email: "owner@example.test" }))
      .status,
    409,
  );

  // Someone who forgot their password gets a new link. What they saved stays.
  const password = "another-invented-password";
  const again = await invite("colleague@example.test");
  assert.equal(await statusOf("colleague@example.test"), "in");
  assert.equal(
    (await join_(again, "colleague@example.test", password)).status,
    201,
  );
  assert.ok((await signIn("colleague@example.test")).error);

  // Open, then shut again.
  const { client, token } = await signIn("colleague@example.test", password);
  assert.equal((await call("/files", token)).status, 403);
  const setDoor = (who, open) => call("/people/door", who, "PUT", { open });
  assert.equal((await setDoor(token, true)).status, 403);
  assert.equal((await setDoor(owner, true)).status, 200);
  assert.equal((await call("/files", token)).status, 200);

  // Inside, a colleague still can't let anyone in, or see who is.
  for (const [path, method, body] of [
    ["/people", "GET"],
    ["/people", "POST", { email: "friend@example.test" }],
    ["/people/door", "PUT", { open: true }],
  ])
    assert.equal((await call(path, token, method, body)).status, 403);
  assert.deepEqual((await client.from("people_links").select()).data, []);
  assert.ok(
    (
      await client
        .from("people_links")
        .insert({ email: "friend@example.test", link_hash: "made up" })
    ).error,
  );
  assert.ok((await client.rpc("set_door", { let_in: true })).error);
  assert.ok((await client.from("app_owner").select()).error);
  assert.ok(
    (await client.rpc("account_of", { person_email: "owner@example.test" }))
      .error,
  );
  assert.ok((await member().rpc("is_owner")).error);

  // An old link, a second link, and one that ran out.
  const first = await invite("friend@example.test");
  const second = await invite("friend@example.test");
  assert.equal((await join_(first, "friend@example.test")).status, 403);
  await db.query(
    "update public.people_links set expires_at = now() - interval '1 minute' where email = 'friend@example.test'",
  );
  assert.equal(await statusOf("friend@example.test"), "ended");
  assert.equal((await join_(second, "friend@example.test")).status, 403);

  // Removed means out, and what they saved goes too. That holds when the app never heard back
  // about the account it made.
  const { rows } = await db.query(
    "select id, user_id from public.people_links where email = 'colleague@example.test' and removed_at is null",
  );
  await client.from("profiles").insert({
    id: rows[0].user_id,
    display_name: "Colleague",
  });
  const saved = client.storage.from("private-files");
  const file = new Blob(["a note"], { type: "text/plain" });
  for (const name of ["/note.txt", "/holiday/note.txt"])
    assert.equal(
      (await saved.upload(rows[0].user_id + name, file)).error,
      null,
    );
  // The copy that the build took before the last change.
  await db.query(
    "insert into live_copies.public_starter_test_notes (member_id, words) values ($1, 'theirs'), (null, 'about them')",
    [rows[0].user_id],
  );
  await db.query(
    "update public.people_links set user_id = null where id = $1",
    [rows[0].id],
  );
  assert.deepEqual(await call("/people/" + rows[0].id, owner, "DELETE"), {
    status: 200,
    body: { left: null },
  });
  assert.ok((await signIn("colleague@example.test", password)).error);
  assert.equal((await call("/files", token)).status, 401);
  const left = await db.query(
    `select (select count(*) from public.profiles where id = $1)
       + (select count(*) from live_copies.public_starter_test_notes)
       + (select count(*) from storage.objects where starts_with(name, $1::text)) as n`,
    [rows[0].user_id],
  );
  assert.equal(Number(left.rows[0].n), 0);
  assert.equal(await statusOf("colleague@example.test"), undefined);

  // An account that was there before the link is not the link's to delete.
  const hand = await addByHand("hand@example.test");
  await invite("hand@example.test");
  const byHand = await db.query(
    "select id from public.people_links where email = 'hand@example.test' and removed_at is null",
  );
  assert.deepEqual(
    await call("/people/" + byHand.rows[0].id, owner, "DELETE"),
    {
      status: 200,
      body: { left: "account" },
    },
  );
  assert.equal((await signIn("hand@example.test")).error, null);
  assert.equal(
    (await db.query("select from auth.users where id = $1", [hand])).rowCount,
    1,
  );
  await db.query(
    "insert into public.profiles (id, display_name) values ($1, 'Hand')",
    [hand],
  );
  const forHand = await invite("hand@example.test");
  assert.equal(
    (await join_(forHand, "hand@example.test", password)).status,
    201,
  );
  const joined = await db.query(
    "select id from public.people_links where user_id = $1 and removed_at is null",
    [hand],
  );
  assert.deepEqual(
    await call("/people/" + joined.rows[0].id, owner, "DELETE"),
    {
      status: 200,
      body: { left: "account" },
    },
  );
  assert.equal(await statusOf("hand@example.test"), undefined);
  assert.equal((await signIn("hand@example.test", password)).error, null);
  assert.equal(
    (
      await db.query("select display_name from public.profiles where id = $1", [
        hand,
      ])
    ).rows[0].display_name,
    "Hand",
  );

  // A table that forgot to let go of people's records is owned up to, and they are still out.
  const third = await invite("friend@example.test");
  assert.equal((await join_(third, "friend@example.test")).status, 201);
  const friend = await db.query(
    "select id, user_id from public.people_links where email = 'friend@example.test' and removed_at is null",
  );
  await db.query("insert into public.profiles values ($1, 'Friend')", [
    friend.rows[0].user_id,
  ]);
  await db.query(
    "insert into public.starter_test_notes (member_id) values ($1)",
    [friend.rows[0].user_id],
  );
  const old = (await signIn("friend@example.test")).client;
  assert.equal((await old.rpc("door_is_open")).data, true);
  assert.deepEqual(
    await call("/people/" + friend.rows[0].id, owner, "DELETE"),
    {
      status: 200,
      body: { left: "records" },
    },
  );
  assert.ok((await signIn("friend@example.test")).error);
  assert.equal((await old.rpc("door_is_open")).data, false);
  // The pass they already had can't save a file either.
  const late = await old.storage
    .from("private-files")
    .upload(friend.rows[0].user_id + "/late.txt", file);
  assert.ok(late.error);
  assert.equal(await statusOf("friend@example.test"), undefined);
  await db.query("delete from public.starter_test_notes");

  await setDoor(owner, false);
  assert.equal((await call("/files", added)).status, 403);
});
