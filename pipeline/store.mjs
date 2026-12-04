// The data files as database rows. Shared by the Trigger.dev tasks, the local runner, the compare step
// and the site's /api/data route, so they all agree on how a file is split into rows and put back together.
import pg from "pg";

export const SITE = "https://buildweek.ai";

// Which schema each login writes. A run names the login it expects and refuses to go on as any other.
export const LOGINS = {
  bw_shadow: { schema: "buildweek_shadow", env: "BUILDWEEK_PIPELINE_DATABASE_URL" },
  bw_live: { schema: "buildweek", env: "BUILDWEEK_LIVE_DATABASE_URL" },  // changes rows; can't drop or alter
  bw_reader: { schema: "buildweek", env: "BUILDWEEK_READ_DATABASE_URL" },
};

// How each file is laid out. `sections` are the lists inside it; "" means the file itself is the list.
export const FILES = {
  events: { sections: [""], key: r => r.link, source: r => r.source },
  colinslist: { sections: ["programs", "bounties", "jobs"], key: r => r.url, source: (r, s) => r.source || s },
  agent: { sections: [] },
  social: { sections: [] },
};

/** A file's JSON as { doc, rows }: the items become rows, everything else stays in doc. */
export function split(file, json) {
  const spec = FILES[file];
  const rows = [];
  let doc = json;
  for (const section of spec.sections) {
    const items = section ? json[section]?.items : json;
    if (!Array.isArray(items)) throw new Error(`${file}: no list at ${section || "the top"}`);
    items.forEach((data, position) => {
      const key = spec.key(data);
      if (typeof key !== "string" || !key) throw new Error(`${file}: item ${position} of ${section || "the list"} has no key`);
      rows.push({ section, key, source: String(spec.source(data, section) || "unknown"), position, data });
    });
    doc = section ? { ...doc, [section]: { ...json[section], items: undefined } } : {};
  }
  return { doc: JSON.parse(JSON.stringify(doc)), rows };
}

/** The reverse of split: the file's JSON as the page expects it. */
export function join(file, doc, rows) {
  const spec = FILES[file];
  const of = s => rows.filter(r => r.section === s).sort((a, b) => a.position - b.position).map(r => r.data);
  if (!spec.sections.length) return doc;
  if (spec.sections[0] === "") return of("");
  const out = { ...doc };
  for (const s of spec.sections) out[s] = { ...doc[s], items: of(s) };
  return out;
}

/** Connect with the address in the login's variable; refuse if we are anyone but that login, or the tables are missing. */
export async function connect(login) {
  const { schema, env } = LOGINS[login] ?? {};
  if (!schema) throw new Error(`unknown login ${login}`);
  if (!process.env[env]) throw new Error(`${env} is not set`);
  const db = new pg.Client({ connectionString: process.env[env], connectionTimeoutMillis: 15000 });
  await db.connect();
  try {
    const who = (await db.query("SELECT current_user AS u")).rows[0].u;
    if (who !== login) throw new Error(`connected as ${who}; this run only works as ${login}`);
    // Setup (pipeline/setup.sql) is the owner's job. A run only checks it was done.
    const ready = (await db.query("SELECT to_regclass($1) IS NOT NULL AND to_regclass($2) IS NOT NULL AS ok", [`${schema}.files`, `${schema}.rows`])).rows[0].ok;
    if (!ready) throw new Error(`tables in ${schema} are missing; the owner runs pipeline/setup.mjs once`);
  } catch (err) { await db.end(); throw err; }
  return { db, schema, login };
}

/** { json, refreshedAt } for a file, or null when the schema has no copy of it. */
export async function readFile({ db, schema }, file) {
  const head = (await db.query(`SELECT doc, refreshed_at FROM ${schema}.files WHERE file = $1`, [file])).rows[0];
  if (!head) return null;
  const rows = (await db.query(`SELECT section, position, data FROM ${schema}.rows WHERE file = $1`, [file])).rows;
  return { json: join(file, head.doc, rows), refreshedAt: head.refreshed_at };
}

/** Replace a file's rows in one transaction. A list that was full is never replaced by an empty one. */
export async function writeFile({ db, schema }, file, json) {
  const { doc, rows } = split(file, json);
  await db.query("BEGIN");
  try {
    for (const section of FILES[file].sections) {
      const had = (await db.query(`SELECT count(*)::int AS n FROM ${schema}.rows WHERE file = $1 AND section = $2`, [file, section])).rows[0].n;
      if (had && !rows.some(r => r.section === section)) throw new Error(`${file}/${section || "list"}: refusing to replace ${had} rows with none`);
    }
    await db.query(`DELETE FROM ${schema}.rows WHERE file = $1`, [file]);
    await db.query(
      `INSERT INTO ${schema}.rows (file, section, key, source, position, data)
       SELECT $1, r.section, r.key, r.source, r.position, r.data
       FROM jsonb_to_recordset($2::jsonb) AS r(section text, key text, source text, position int, data jsonb)`,
      [file, JSON.stringify(rows)]);
    await db.query(
      `INSERT INTO ${schema}.files (file, doc, refreshed_at) VALUES ($1, $2::jsonb, now())
       ON CONFLICT (file) DO UPDATE SET doc = EXCLUDED.doc, refreshed_at = now()`,
      [file, JSON.stringify(doc)]);
    await db.query("COMMIT");
  } catch (err) { await db.query("ROLLBACK"); throw err; }
  return rows.length;
}

/** A data file as the live site serves it. */
export async function siteFile(file) {
  const res = await fetch(`${SITE}/${file}.json`, { signal: AbortSignal.timeout(20000), redirect: "error" });
  if (!res.ok) throw new Error(`${SITE}/${file}.json answered ${res.status}`);
  return { json: await res.json(), modified: res.headers.get("last-modified") };
}
