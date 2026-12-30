// Runs the online build against a real Supabase database: the one the checks start.
// It changes that database, so it never takes an address from outside.
import assert from "node:assert/strict";
import {
  cpSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { createClient } from "@supabase/supabase-js";
import pg from "pg";
import { commandOutput, supabaseCommand } from "../../scripts/local-tools.mjs";
import { prepare } from "../../scripts/online/prepare.mjs";
import { Stop } from "../../scripts/online/stop.mjs";
import { emptyProject } from "../support/empty-project.mjs";

const url = "postgresql://postgres:postgres@127.0.0.1:58322/postgres";
const apiUrl = "http://127.0.0.1:58321";
const password = "invented-practice-words";
const status = JSON.parse(
  commandOutput(supabaseCommand(), "status", "-o", "json") ?? "{}",
);
const publishable = status.PUBLISHABLE_KEY;
assert.ok(publishable, "Start the local database and try again.");
const env = {
  WORKERS_CI_BRANCH: "main",
  PRACTICE_DATABASE_URL: url,
  PRACTICE_PUBLISHABLE_KEY: publishable,
  PRACTICE_PASSWORD: password,
};
const db = new pg.Client({ connectionString: url });
const root = mkdtempSync(join(tmpdir(), "online-"));
const migrations = join(root, "supabase/migrations");
const said = [];
const build = (more = {}) =>
  prepare({
    env: { ...env, ...more },
    root,
    say: (line) => said.push(line),
  });
const add = (name, sql) => writeFileSync(join(migrations, name), sql);
const stageIs = (stage) =>
  writeFileSync(
    join(root, "online.json"),
    JSON.stringify({ course: null, stage, address: null }),
  );
const remove = (name) => rmSync(join(migrations, name));
const member = () =>
  createClient(apiUrl, publishable, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
async function signIn(email, words = password) {
  const client = member();
  const { data, error } = await client.auth.signInWithPassword({
    email,
    password: words,
  });
  return { client, error, id: data.user?.id };
}
// Everything a stopped build must leave alone.
async function picture() {
  const { rows } = await db.query(`
    select 'relation' as what, n.nspname || '.' || c.relname || ' ' || c.relrowsecurity || ' ' || coalesce(c.relacl::text, '') as detail
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname !~ '^pg_' and n.nspname <> 'information_schema'
    union all select 'function', p.oid::regprocedure::text from pg_proc p where p.pronamespace = 'public'::regnamespace
    union all select 'policy', tablename || '.' || policyname || ' ' || roles::text from pg_policies
    union all select 'bucket', id || ' ' || public from storage.buckets
    union all select 'migration', version from supabase_migrations.schema_migrations
    union all select 'person', id || email || encrypted_password from auth.users
    union all select 'profile', id || display_name from public.profiles
    order by 1, 2`);
  return rows;
}
async function stops(file, sql, expected, more) {
  const earlier = await picture();
  add(file, sql);
  try {
    await assert.rejects(build(more), (error) => {
      assert.ok(error instanceof Stop, "only a Stop may be printed");
      assert.match(error.message, expected);
      return true;
    });
  } finally {
    remove(file);
  }
  assert.deepEqual(await picture(), earlier);
}

before(async () => {
  for (const name of ["supabase", "wrangler.jsonc", "online.json"])
    cpSync(name, join(root, name), {
      recursive: true,
      filter: (path) => !path.includes(".temp"),
    });
  // A practice copy, whatever this app has grown into since.
  stageIs("practice");
  await db.connect();
});
after(async () => {
  // Leaves the database as this app's own migrations make it, ready for the browser checks.
  for (const name of readdirSync(migrations))
    if (name.startsWith("2999")) remove(name);
  await build().catch(() => {});
  await db.end();
  rmSync(root, { recursive: true, force: true });
});

test("a database that already holds something is left alone", async () => {
  // The checks' own start has put the migrations in, without this build's mark.
  const earlier = await picture();
  await assert.rejects(build(), /already holds something else/);
  assert.deepEqual(await picture(), earlier);
});

test("a change can't be the first thing in practice", async () => {
  await assert.rejects(
    build({ WORKERS_CI_BRANCH: "week-15" }),
    /main address isn't set up yet/,
  );
});

test("an empty project becomes a practice copy with two members", async () => {
  await emptyProject(db);
  await build();
  for (const email of ["member-a@example.test", "member-b@example.test"])
    assert.equal((await signIn(email)).error, null);
  assert.ok((await signIn("tester@example.test")).error);
  const settings = JSON.parse(readFileSync(join(root, "wrangler.jsonc")));
  assert.deepEqual(settings.vars, {
    APP_ENV: "practice",
    APP_MISSING: [],
    APP_KEYS: [],
    SUPABASE_URL: apiUrl,
    SUPABASE_PUBLISHABLE_KEY: publishable,
  });
  // Member A runs a practice copy.
  for (const [letter, runs] of [
    ["a", true],
    ["b", false],
  ]) {
    const { client } = await signIn(`member-${letter}@example.test`);
    assert.equal((await client.rpc("is_owner")).data, runs);
    assert.ok((await client.from("app_owner").select()).error);
  }
});

test("a second build changes nothing", async () => {
  const earlier = await picture();
  await build();
  assert.deepEqual(await picture(), earlier);
});

test("a stranger who joins through Supabase gets no session", async () => {
  const { data, error } = await member().auth.signUp({
    email: "stranger@example.test",
    password: "a-stranger-of-twelve",
  });
  assert.equal(data?.session ?? null, null);
  assert.equal(error, null);
  assert.ok(
    (await signIn("stranger@example.test", "a-stranger-of-twelve")).error,
  );
  await db.query(
    "delete from auth.users where email = 'stranger@example.test'",
  );
});

const table = (name) =>
  `create table public.${name} (id uuid primary key default gen_random_uuid(), member_id uuid not null default auth.uid(), words text);`;
const literal = (words) => words.replace(/[.()]/g, "\\$&");
const lock = (name) =>
  `alter table public.${name} enable row level security;
   create policy own_${name} on public.${name} for all to authenticated using ((select auth.uid()) = member_id) with check ((select auth.uid()) = member_id);
   grant select, insert, update, delete on public.${name} to authenticated;`;
const unsafe = {
  "row-level security off": [
    table("sample_notes"),
    /"sample_notes" has row-level security off/,
  ],
  "row-level security off on a part of a table": [
    `create table public.sample_log (id int, at date) partition by range (at);
     alter table public.sample_log enable row level security;
     create table public.sample_log_2027 partition of public.sample_log for values from ('2027-01-01') to ('2028-01-01');`,
    /"sample_log_2027" has row-level security off/,
  ],
  "row-level security turned off again": [
    "alter table public.profiles disable row level security;",
    /"profiles" has row-level security off/,
  ],
  "a table signed-out visitors may read": [
    table("sample_notes") +
      lock("sample_notes") +
      "grant select on public.sample_notes to anon;",
    /"sample_notes" is open to signed-out visitors/,
  ],
  "one column signed-out visitors may read": [
    table("sample_notes") +
      lock("sample_notes") +
      "grant select (words) on public.sample_notes to public;",
    /"sample_notes" is open to signed-out visitors/,
  ],
  "a table outside public that visitors may read": [
    `create schema sample_club; create table sample_club.notes (id int);
     grant usage on schema sample_club to anon; grant select on sample_club.notes to anon;`,
    /"sample_club.notes" is open to signed-out visitors/,
  ],
  "a view that shows every member's records": [
    "create view public.sample_view as select * from public.profiles; grant select on public.sample_view to authenticated;",
    /"sample_view" shows every member's records/,
  ],
  "a stored copy of every member's records": [
    "create materialized view public.sample_copy as select * from public.profiles; grant select on public.sample_copy to authenticated;",
    /"sample_copy" shows every member's records/,
  ],
  "a function signed-out visitors may use": [
    `create function public.sample_names() returns setof text language sql security definer set search_path = '' as 'select display_name from public.profiles';
     grant execute on function public.sample_names() to anon;`,
    /Signed-out visitors can use the function "sample_names"/,
  ],
  "a rule that lets any member change every record": [
    table("sample_notes") +
      lock("sample_notes") +
      "create policy anyone_changes on public.sample_notes for update to authenticated using (true);",
    /Any member can change every record in "sample_notes"/,
  ],
  "a public file store": [
    "insert into storage.buckets (id, name, public) values ('sample-photos', 'sample-photos', true);",
    /The file store "sample-photos" is public/,
  ],
  "a file store made public later": [
    "update storage.buckets set public = true where id = 'private-files';",
    /The file store "private-files" is public/,
  ],
  "a file rule for everyone": [
    "create policy anyone_reads on storage.objects for select using (bucket_id = 'private-files');",
    /The file rule "anyone_reads" lets signed-out visitors in/,
  ],
  "a rule on Supabase's own list of people": [
    "create policy sample_rule on auth.users for select to authenticated using (true);",
    /opens auth\.users, which Supabase looks after/,
  ],
  "a rule that opens everyone's files": [
    "create policy sample_rule on storage.objects for select to authenticated using (bucket_id = 'private-files');",
    /reach people's files/,
  ],
  "a new table over an old one": [
    `create table public.sample_all (display_name text not null); alter table public.sample_all enable row level security;
     alter table public.profiles inherit public.sample_all;`,
    /puts a new table over profiles/,
  ],
  "a commit that would keep an open table": [
    "begin;\n" + table("sample_notes") + "\ncommit;",
    /has its own begin or commit/,
  ],
  "a commit in the middle": [
    table("sample_notes") + "commit;\ncreate table public.more (id int);",
    /has its own begin or commit/,
  ],
  "a commit inside a block": [
    table("sample_notes") + "do $$ begin commit; end $$;",
    /didn't run/,
  ],
  "a mistake after an open table": [
    table("sample_notes") + "\nselect * from public.nothing_here;",
    /didn't run \(PostgreSQL code 42P01, line 2\)/,
  ],
};
for (const [name, [sql, expected]] of Object.entries(unsafe))
  test("the build stops, and keeps nothing: " + name, () =>
    stops("29990101000000_change.sql", sql, expected),
  );

test("a safe table is kept, and member B can't reach member A's records", async () => {
  add("29990101000000_notes.sql", table("sample_notes") + lock("sample_notes"));
  await build({ WORKERS_CI_BRANCH: "week-15" });
  const settings = JSON.parse(readFileSync(join(root, "wrangler.jsonc")));
  assert.equal(settings.previews.vars.APP_CHANGE, "week-15");
  assert.equal(settings.vars.APP_CHANGE, undefined);
  const a = await signIn("member-a@example.test");
  const b = await signIn("member-b@example.test");
  const kept = await a.client
    .from("sample_notes")
    .insert({ words: "mine" })
    .select()
    .single();
  assert.equal(kept.error, null);
  assert.equal(
    (await a.client.from("profiles").upsert({ id: a.id, display_name: "A" }))
      .error,
    null,
  );
  await a.client.storage
    .from("private-files")
    .upload(a.id + "/a.txt", new Blob(["mine"], { type: "text/plain" }));
  for (const [name, id] of [
    ["sample_notes", kept.data.id],
    ["profiles", a.id],
  ]) {
    assert.deepEqual(
      (await b.client.from(name).select().eq("id", id)).data,
      [],
    );
    await b.client.from(name).delete().eq("id", id);
    assert.equal(
      (await a.client.from(name).select().eq("id", id)).data.length,
      1,
    );
    assert.ok((await member().from(name).select()).error);
  }
  await b.client
    .from("sample_notes")
    .update({ words: "theirs" })
    .eq("id", kept.data.id);
  assert.equal(
    (await a.client.from("sample_notes").select().single()).data.words,
    "mine",
  );
  assert.ok(
    (await b.client.storage.from("private-files").download(a.id + "/a.txt"))
      .error,
  );
});

test("undoing a merged change makes practice fresh, and only on the main address", async () => {
  const fresh = "Your practice records were made fresh.";
  const notes = readFileSync(join(migrations, "29990101000000_notes.sql"));
  // Still open, so building main leaves the change's table alone.
  remove("29990101000000_notes.sql");
  await build();
  assert.ok(!said.includes(fresh));
  // Merged, then undone. The undo's own address must not take the table from main.
  add("29990101000000_notes.sql", notes);
  await build();
  remove("29990101000000_notes.sql");
  const earlier = await picture();
  await build({ WORKERS_CI_BRANCH: "revert-1-week-15" });
  assert.deepEqual(await picture(), earlier);
  add("29990102000000_more.sql", table("sample_more") + lock("sample_more"));
  await assert.rejects(
    build({ WORKERS_CI_BRANCH: "week-16" }),
    /behind your main address/,
  );
  remove("29990102000000_more.sql");
  assert.deepEqual(await picture(), earlier);
  await build();
  assert.ok(said.includes(fresh));
  const { rows: left } = await db.query(
    `select to_regclass('public.sample_notes') is null as table_gone,
       not exists (select from public.profiles where display_name = 'A') as records_gone,
       not exists (select from storage.objects) as files_gone,
       (select count(*)::int from auth.users) as people`,
  );
  assert.deepEqual(left[0], {
    table_gone: true,
    records_gone: true,
    files_gone: true,
    people: 2,
  });
  assert.equal((await signIn("member-a@example.test")).error, null);

  // Rewritten before it is merged.
  add("29990101000000_notes.sql", notes);
  await build({ WORKERS_CI_BRANCH: "week-15" });
  said.length = 0;
  add(
    "29990101000000_notes.sql",
    table("sample_notes") +
      "alter table public.sample_notes add column mood text;" +
      lock("sample_notes"),
  );
  await build({ WORKERS_CI_BRANCH: "week-15" });
  assert.ok(said.includes(fresh));
  const { rows } = await db.query(
    "select count(*)::int as n from information_schema.columns where table_name = 'sample_notes' and column_name = 'mood'",
  );
  assert.equal(rows[0].n, 1);
});

test("rewriting an open change never forgets what is on the main address", async () => {
  const notes = "29990101000000_notes.sql";
  const merged = "29990100000000_merged.sql";
  const onMain = table("sample_merged") + lock("sample_merged");
  const open = readFileSync(join(migrations, notes));
  const week15 = { WORKERS_CI_BRANCH: "week-15" };
  remove(notes);
  add(merged, onMain);
  await build();
  add(notes, open);
  await build(week15);
  // A change may alter what it added itself. It may never touch what main put there.
  const more = "29990102000000_more.sql";
  add(
    more,
    `alter table public.sample_notes rename words to text;
     insert into storage.buckets (id, name) values ('sample-files', 'sample-files');
     update storage.buckets set file_size_limit = 1000 where id = 'sample-files';`,
  );
  await build(week15);
  remove(more);
  add(notes, open + "\n-- again");
  await build(week15);
  await db.query(
    "insert into public.sample_merged (member_id, words) select id, 'mine' from auth.users limit 1",
  );
  for (const [sql, part] of [
    ["drop table public.sample_merged;", "the table sample_merged"],
    [
      "alter table public.sample_merged drop column words;",
      "the column sample_merged.words",
    ],
    [
      "alter policy own_profile_read on public.profiles using (true);",
      'the rule "own_profile_read" on profiles',
    ],
    [
      "create or replace function public.is_owner() returns boolean language sql stable security definer set search_path = '' as 'select true';",
      "the function is_owner()",
    ],
    [
      "update public.sample_merged set words = 'lost';",
      "what is saved in public.sample_merged",
    ],
  ])
    await stops(
      more,
      sql,
      new RegExp(`address is using.*${literal(part)}`),
      week15,
    );

  const earlier = await picture();
  add(merged, onMain + "\n-- edited");
  await assert.rejects(build(week15), /already on your main address/);
  remove(merged);
  add(notes, open + "\n-- and again");
  await assert.rejects(build(week15), /behind your main address/);
  assert.deepEqual(await picture(), earlier);

  // Main itself undoes it. A stranger who never confirmed their email doesn't stop that. Someone
  // who did confirm still does.
  remove(notes);
  await db.query(
    "insert into auth.users (id, email, email_confirmed_at) values (gen_random_uuid(), 'stranger@example.test', now())",
  );
  await assert.rejects(build(), /an account this app didn't make/);
  await db.query(
    "update auth.users set email_confirmed_at = null where email = 'stranger@example.test'",
  );
  await build();
  const { rows } = await db.query(
    "select to_regclass('public.sample_merged') is null as gone, exists (select from auth.users where email = 'stranger@example.test') as left_alone",
  );
  assert.deepEqual(rows[0], { gone: true, left_alone: true });
  await db.query(
    "delete from auth.users where email = 'stranger@example.test'",
  );
  add(notes, open);
  await build(week15);
});

test("an unsafe change is stopped before practice is made fresh", async () => {
  const kept = readFileSync(join(migrations, "29990101000000_notes.sql"));
  remove("29990101000000_notes.sql");
  await stops(
    "29990102000000_open.sql",
    table("sample_open"),
    /"sample_open" has row-level security off/,
  );
  add("29990101000000_notes.sql", kept);
});

test("a new practice password replaces the old one", async () => {
  const a = await signIn("member-a@example.test");
  const fresh = "another-invented-one";
  await build({ PRACTICE_PASSWORD: fresh });
  assert.ok((await signIn("member-a@example.test")).error);
  assert.equal((await signIn("member-a@example.test", fresh)).error, null);
  assert.ok((await a.client.auth.getUser()).error);
  await build();
});

// Member A saves one record. True while it is still there.
async function saveOne() {
  const a = await signIn("member-a@example.test");
  const { error } = await a.client
    .from("profiles")
    .upsert({ id: a.id, display_name: "Kept" });
  assert.equal(error, null);
}
const stillThere = async () =>
  (
    await db.query(
      "select exists (select from public.profiles where display_name = 'Kept') as yes",
    )
  ).rows[0].yes;
const appStage = (block = "vars") => {
  const { vars, previews } = JSON.parse(
    readFileSync(join(root, "wrangler.jsonc")),
  );
  return (block === "vars" ? vars : previews.vars).APP_ENV;
};

test("a change that asks for staging clears nothing and stays practice", async () => {
  await saveOne();
  stageIs("staging");
  await build({ WORKERS_CI_BRANCH: "week-19" });
  assert.equal(await stillThere(), true);
  assert.equal(appStage("previews"), "practice");
  assert.ok((await signIn("tester@example.test")).error);
});

test("building the live branch clears nothing", async () => {
  const earlier = await picture();
  const onLive = { WORKERS_CI_BRANCH: "live" };
  await assert.rejects(build(onLive), /can't use PRACTICE_/);
  assert.deepEqual(await picture(), earlier);
  // The practice app builds that branch too, as one more change.
  await build({ ...onLive, WRANGLER_CI_OVERRIDE_NAME: "club" });
  assert.equal(await stillThere(), true);
  assert.equal(appStage("previews"), "practice");
});

test("becoming staging stops if anybody or anything isn't this app's", async () => {
  await db.query(
    "insert into auth.users (id, email) values (gen_random_uuid(), 'someone@example.test')",
  );
  let earlier = await picture();
  await assert.rejects(build(), /an account this app didn't make/);
  assert.deepEqual(await picture(), earlier);
  await db.query("delete from auth.users where email = 'someone@example.test'");

  await db.query(
    "create table public.by_hand (id int); alter table public.by_hand enable row level security",
  );
  earlier = await picture();
  await assert.rejects(
    build(),
    /something this app didn't make: public.by_hand/,
  );
  assert.deepEqual(await picture(), earlier);
  await db.query("drop table public.by_hand");
  assert.equal(await stillThere(), true);
});

test("becoming staging clears the records once, and never again", async () => {
  said.length = 0;
  await build();
  assert.equal(await stillThere(), false);
  assert.equal(appStage(), "staging");
  assert.match(
    said.join("\n"),
    /Cleared: [1-9]\d* records, 0 files and 2 practice people\./,
  );
  for (const email of ["member-a", "member-b", "tester"])
    assert.equal((await signIn(email + "@example.test")).error, null);

  await saveOne();
  said.length = 0;
  for (const stage of ["practice", "staging", "practice", "staging"]) {
    stageIs(stage);
    await build();
    assert.equal(appStage(), stage);
    assert.equal(await stillThere(), true, stage);
  }
  assert.doesNotMatch(said.join("\n"), /Cleared/);
});

// The people on practice are invented. From staging on, the same change is refused.
const buddy =
  "alter table public.profiles add column starter_test_buddy_id uuid references auth.users(id) on delete cascade; create policy starter_test_buddy_reads on public.profiles for select to authenticated using ((select auth.uid()) = starter_test_buddy_id);";
const sampleBuddy = "29990103000000_buddy.sql";

test("on staging, a change can't open an old table to a buddy", async () => {
  stageIs("staging");
  const refused = /^profiles is already in your app, .* press Share/;
  await stops(sampleBuddy, buddy, refused, { WORKERS_CI_BRANCH: "week-20" });
  // Merged all the same, it still doesn't get in.
  await stops(sampleBuddy, buddy, refused);
});

test("on practice, a change may open an old table to a buddy", async () => {
  stageIs("practice");
  add(sampleBuddy, buddy);
  await build({ WORKERS_CI_BRANCH: "week-16" });
  const { rows } = await db.query(
    "select from pg_policies where policyname = 'starter_test_buddy_reads'",
  );
  assert.equal(rows.length, 1);
  await build();
  // It was there before staging, so staging takes it.
  stageIs("staging");
  await build();
});

test("if the tool can't be fetched, nothing is cleared", async () => {
  const kept = readFileSync(join(migrations, "29990101000000_notes.sql"));
  remove("29990101000000_notes.sql");
  const earlier = await picture();
  const path = process.env.PATH;
  process.env.PATH = "/nowhere";
  try {
    await assert.rejects(build(), /couldn't fetch a tool/);
  } finally {
    process.env.PATH = path;
  }
  assert.deepEqual(await picture(), earlier);
  add("29990101000000_notes.sql", kept);
});

test("nothing the build said holds a value", () => {
  const words = said.join("\n");
  assert.ok(words);
  for (const value of [
    url,
    "postgres:postgres",
    password,
    publishable,
    status.SECRET_KEY,
  ])
    assert.ok(!words.includes(value));
  assert.deepEqual(readdirSync(join(root, ".online")), ["secrets.json"]);
  assert.equal(readFileSync(join(root, ".online/secrets.json"), "utf8"), "{}");
});
