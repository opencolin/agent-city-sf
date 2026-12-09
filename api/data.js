// Vercel function: GET /api/data?file=events, reached as /events.json (see the rewrites in vercel.json).
// A data file (events, colinslist, agent, social) from the database, in the shape the page has always read.
// If the database isn't configured, is down, or has no copy, the last committed copy in public/fallback/
// is served instead, so the page never depends on the database being up. Cached at the edge for 5 minutes.
// Set BUILDWEEK_DATA_FROM=file in Vercel to serve only the committed copies.
import fs from "node:fs/promises";
import path from "node:path";
import pg from "pg";
import { FILES, join } from "../pipeline/store.mjs";

const SCHEMA = "buildweek";

export async function fromDatabase(file) {
  if (!process.env.BUILDWEEK_READ_DATABASE_URL || process.env.BUILDWEEK_DATA_FROM === "file") return null;
  const db = new pg.Client({ connectionString: process.env.BUILDWEEK_READ_DATABASE_URL, connectionTimeoutMillis: 4000, statement_timeout: 4000 });
  await db.connect();
  try {
    const head = (await db.query(`SELECT doc, refreshed_at FROM ${SCHEMA}.files WHERE file = $1`, [file])).rows[0];
    if (!head) return null;
    const rows = (await db.query(`SELECT section, position, data FROM ${SCHEMA}.rows WHERE file = $1`, [file])).rows;
    return { json: join(file, head.doc, rows), at: head.refreshed_at };
  } finally { await db.end(); }
}

export default async function handler(req, res) {
  const file = String(req.query.file || "");
  if (!Object.hasOwn(FILES, file)) return res.status(404).json({ error: "unknown file" });
  let data = null;
  try { data = await fromDatabase(file); } catch (err) { console.error(`data: database read failed for ${file}:`, err?.code || err?.name); }
  if (data) {
    res.setHeader("x-data-source", "database");
    res.setHeader("x-data-refreshed", new Date(data.at).toISOString());
    res.setHeader("Cache-Control", "public, s-maxage=300, stale-while-revalidate=3600");
    return res.status(200).json(data.json);
  }
  // The committed copy, read from this deployment's own files (bundled by "includeFiles" in vercel.json).
  // Never fetched by address: the request's Host header is not something to build a URL from.
  let text;
  try { text = await fs.readFile(path.join(process.cwd(), "public", "fallback", `${file}.json`), "utf8"); }
  catch (err) { return res.status(502).json({ error: "no data" }); }
  res.setHeader("x-data-source", "file");
  res.setHeader("Cache-Control", "public, s-maxage=60, stale-while-revalidate=600");
  res.setHeader("content-type", "application/json; charset=utf-8");
  return res.status(200).send(text);
}
