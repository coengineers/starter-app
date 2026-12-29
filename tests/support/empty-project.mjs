import { clearPractice } from "../../scripts/online/database.mjs";

// Takes the checks' own database back to a new project with nothing in it.
export async function emptyProject(db) {
  await db.query("begin");
  // After a build that was cut off, the tool's own table may not be there.
  await db.query(
    `create schema if not exists supabase_migrations;
     create table if not exists supabase_migrations.schema_migrations (version text primary key, statements text[], name text);
     drop schema if exists practice_build, live_build, live_copies cascade;
     delete from auth.users where email like '%@example.test';
     create schema practice_build;
     create table practice_build.migrations (version text primary key, hash text);
     create table practice_build.things as
       select format('%I.%I', schemaname, tablename) as name from pg_tables where schemaname = 'public'
       union all select format('%I.%I', schemaname, viewname) from pg_views where schemaname = 'public'
       union all select 'file store ' || id from storage.buckets;`,
  );
  await clearPractice(db);
  await db.query(
    "drop schema practice_build cascade; drop schema supabase_migrations cascade",
  );
  await db.query("commit");
}
