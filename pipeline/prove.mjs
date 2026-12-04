// Proves the fences with real queries, as each login. Prints what was allowed and what was refused.
import pg from "pg";
const attempt = async (db, label, sql) => {
  try { const r = await db.query(sql); console.log(`  allowed  ${label} (${r.rowCount ?? 0} rows)`); }
  catch (e) { console.log(`  REFUSED  ${label}: ${e.message}`); }
};
for (const [name, tests] of Object.entries({
  BUILDWEEK_PIPELINE_DATABASE_URL: [
    ["read live", "SELECT count(*) FROM buildweek.rows"],
    ["insert into live", "INSERT INTO buildweek.files (file, doc) VALUES ('proof', '{}')"],
    ["delete from live", "DELETE FROM buildweek.rows"],
    ["write shadow", "INSERT INTO buildweek_shadow.files (file, doc) VALUES ('proof', '{}') ON CONFLICT (file) DO UPDATE SET refreshed_at = now()"],
    ["clean up shadow", "DELETE FROM buildweek_shadow.files WHERE file = 'proof'"],
    ["alter shadow table", "ALTER TABLE buildweek_shadow.rows ADD COLUMN x int"],
    ["drop shadow table", "DROP TABLE buildweek_shadow.rows"],
    ["create a table in shadow", "CREATE TABLE buildweek_shadow.t (x int)"],
    ["read colinslist listings", "SELECT count(*) FROM public.listings"],
    ["read colinslist users", "SELECT count(*) FROM public.users"],
  ],
  BUILDWEEK_LIVE_DATABASE_URL: [
    ["read live", "SELECT count(*) FROM buildweek.rows"],
    ["write live", "INSERT INTO buildweek.files (file, doc) VALUES ('proof', '{}')"],
    ["clean up live", "DELETE FROM buildweek.files WHERE file = 'proof'"],
    ["alter live table", "ALTER TABLE buildweek.rows ADD COLUMN x int"],
    ["drop live table", "DROP TABLE buildweek.rows"],
    ["truncate live table", "TRUNCATE buildweek.rows"],
    ["create a table in live", "CREATE TABLE buildweek.t (x int)"],
    ["read shadow", "SELECT count(*) FROM buildweek_shadow.rows"],
    ["write shadow", "DELETE FROM buildweek_shadow.rows"],
    ["read colinslist users", "SELECT count(*) FROM public.users"],
  ],
  BUILDWEEK_READ_DATABASE_URL: [
    ["read live", "SELECT count(*) FROM buildweek.rows"],
    ["insert into live", "INSERT INTO buildweek.files (file, doc) VALUES ('proof', '{}')"],
    ["read shadow", "SELECT count(*) FROM buildweek_shadow.rows"],
    ["read colinslist users", "SELECT count(*) FROM public.users"],
  ],
})) {
  const db = new pg.Client({ connectionString: process.env[name] });
  await db.connect();
  console.log(`${name} connects as ${(await db.query("select current_user")).rows[0].current_user}`);
  for (const [label, sql] of tests) await attempt(db, label, sql);
  await db.end();
}
