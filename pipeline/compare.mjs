// Old pipeline against new: the files the live site serves (written by the GitHub workflow) against a
// schema in the database. Counts per section and per source, rows on one side only, and how fresh each is.
import { FILES, readFile, siteFile, split } from "./store.mjs";

const hours = t => (t ? Math.round((Date.now() - new Date(t)) / 36e5 * 10) / 10 : null);
const tally = rows => rows.reduce((m, r) => (m[r.source] = (m[r.source] || 0) + 1, m), {});

export async function compare(target, { maxAgeHours = 36, maxDrift = 0.05 } = {}) {
  const report = { schema: target.schema, files: [], problems: [] };
  let agentRan;
  for (const file of Object.keys(FILES)) {
    const [site, mine] = await Promise.all([siteFile(file), readFile(target, file)]);
    // When the old pipeline last wrote the file: colinslist carries its own stamp; the rest are written by the daily agent.
    const oldStamp = file === "colinslist" ? site.json.updated_at : (agentRan ??= (await siteFile("agent")).json.ran_at);
    const entry = { file, old: { ageHours: hours(oldStamp) }, new: { ageHours: mine ? hours(mine.refreshedAt) : null }, sections: [] };
    report.files.push(entry);
    if (!mine) { report.problems.push(`${file}: no copy in ${target.schema}`); continue; }
    if (entry.new.ageHours > maxAgeHours) report.problems.push(`${file}: ${target.schema} copy is ${entry.new.ageHours} h old (limit ${maxAgeHours})`);
    const a = split(file, site.json).rows, b = split(file, mine.json).rows;
    for (const section of FILES[file].sections) {
      const x = a.filter(r => r.section === section), y = b.filter(r => r.section === section);
      const xs = new Set(x.map(r => r.key)), ys = new Set(y.map(r => r.key));
      const onlyOld = x.filter(r => !ys.has(r.key)).map(r => r.key), onlyNew = y.filter(r => !xs.has(r.key)).map(r => r.key);
      const drift = x.length ? Math.abs(y.length - x.length) / x.length : (y.length ? 1 : 0);
      entry.sections.push({ section: section || file, old: x.length, new: y.length, drift, onlyOld, onlyNew, bySource: { old: tally(x), new: tally(y) } });
      if (drift > maxDrift) report.problems.push(`${file}/${section || "list"}: ${x.length} rows old, ${y.length} new (${(drift * 100).toFixed(1)}% apart, limit ${maxDrift * 100}%)`);
    }
  }
  return report;
}

export function print(report, log = console.log) {
  log(`Old = files on the live site. New = ${report.schema}.`);
  for (const f of report.files) {
    log(`\n${f.file}.json   old: ${f.old.ageHours ?? "?"} h old   new: ${f.new.ageHours ?? "missing"}${f.new.ageHours == null ? "" : " h old"}`);
    for (const s of f.sections) {
      log(`  ${s.section}: ${s.old} old, ${s.new} new; ${s.onlyOld.length} only in old, ${s.onlyNew.length} only in new`);
      const names = [...new Set([...Object.keys(s.bySource.old), ...Object.keys(s.bySource.new)])];
      const differing = names.filter(n => (s.bySource.old[n] || 0) !== (s.bySource.new[n] || 0));
      log(`    sources: ${names.length}, ${differing.length} with different counts${differing.length ? ": " + differing.map(n => `${n} ${s.bySource.old[n] || 0}→${s.bySource.new[n] || 0}`).join(", ") : ""}`);
      for (const k of s.onlyOld.slice(0, 8)) log(`    only old: ${k}`);
      for (const k of s.onlyNew.slice(0, 8)) log(`    only new: ${k}`);
    }
  }
  log(report.problems.length ? `\nPROBLEMS:\n- ${report.problems.join("\n- ")}` : "\nNo problems.");
}
