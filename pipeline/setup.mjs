// One-off: creates the schemas, tables and fenced logins. Run by the database owner:
//   OWNER_DATABASE_URL=... node pipeline/setup.mjs
// New logins get a random password, written to .env.local (never printed). Existing logins are left alone.
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import pg from "pg";

const ROLES = { bw_shadow: "BUILDWEEK_PIPELINE_DATABASE_URL", bw_reader: "BUILDWEEK_READ_DATABASE_URL", bw_live: "BUILDWEEK_LIVE_DATABASE_URL" };
const ENV = new URL("../.env.local", import.meta.url);
const owner = process.env.OWNER_DATABASE_URL;
if (!owner) throw new Error("OWNER_DATABASE_URL is not set");

const db = new pg.Client({ connectionString: owner });
await db.connect();
const lines = fs.existsSync(ENV) ? fs.readFileSync(ENV, "utf8").split("\n").filter(Boolean) : [];
for (const [role, name] of Object.entries(ROLES)) {
  const exists = (await db.query("SELECT 1 FROM pg_roles WHERE rolname = $1", [role])).rowCount;
  if (exists && lines.some(l => l.startsWith(name + "="))) { console.log(`${role}: already set up`); continue; }
  const password = randomBytes(24).toString("base64url");
  // Role names come from the fixed list above; the password is random base64url, so neither needs escaping.
  await db.query(`${exists ? "ALTER" : "CREATE"} ROLE ${role} LOGIN PASSWORD '${password}' NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT`);
  const url = new URL(owner);
  url.username = role; url.password = password;
  const kept = lines.filter(l => !l.startsWith(name + "="));
  kept.push(`${name}="${url}"`);  // quoted: connection strings contain &
  lines.splice(0, lines.length, ...kept);
  console.log(`${role}: ${exists ? "password reset" : "created"}, ${name} written to .env.local`);
}
fs.writeFileSync(ENV, lines.join("\n") + "\n", { mode: 0o600 });
await db.query(fs.readFileSync(new URL("./setup.sql", import.meta.url), "utf8"));
console.log("schemas and grants in place");
// Only when asked (--seed-live), and only into an empty live copy: start it from the shadow copy.
// Check the shadow copy first (node pipeline/verify.mjs); this was done once, at switch-over.
if (process.argv.includes("--seed-live") && (await db.query("SELECT count(*)::int AS n FROM buildweek.files")).rows[0].n === 0) {
  await db.query("BEGIN");
  await db.query("INSERT INTO buildweek.files SELECT * FROM buildweek_shadow.files");
  const n = (await db.query("INSERT INTO buildweek.rows SELECT * FROM buildweek_shadow.rows")).rowCount;
  await db.query("COMMIT");
  console.log(`live copy was empty: started it from the shadow copy (${n} rows)`);
}
await db.end();
