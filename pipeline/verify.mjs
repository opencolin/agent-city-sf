// What the runs wrote: when each file was refreshed, row counts, and the daily agent's own report.
//   set -a; . ./.env.local; set +a; node pipeline/verify.mjs
import { compare, print } from "./compare.mjs";
import { connect, readFile } from "./store.mjs";
// Runs as bw_shadow, which can read both copies. Pass "buildweek" to look at the live copy.
const t = await connect("bw_shadow");
t.schema = process.argv[2] === "buildweek" ? "buildweek" : "buildweek_shadow";
console.log("looking at", t.schema);
const now = (await t.db.query("select now() as n")).rows[0].n;
console.log("database time:", now.toISOString());
for (const r of (await t.db.query(`select f.file, f.refreshed_at, (select count(*)::int from ${t.schema}.rows r where r.file = f.file) n from ${t.schema}.files f order by 1`)).rows)
  console.log(`${r.file}: refreshed ${r.refreshed_at.toISOString()} (${Math.round((now - r.refreshed_at) / 6e4)} min ago), ${r.n} rows`);
const agent = (await readFile(t, "agent")).json;
console.log(`\nagent report: ran_at ${agent.ran_at}, ${agent.events} events, ${agent.added.length} added, ${agent.dropped} dropped, ${agent.posts_added} posts`);
for (const l of agent.log) console.log("  " + String(l).slice(0, 160));
console.log();
print(await compare(t.db));
await t.db.end();
