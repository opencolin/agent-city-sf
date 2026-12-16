// Old pipeline against new, both in the database: buildweek_shadow (written by the GitHub workflow)
// against buildweek (the live copy, written by Trigger.dev). Counts per section and per source, rows on
// one side only, and how fresh each file is. Any login that can read both schemas can run it.
import { FILES, readFile, split } from "./store.mjs";

export const OLD = "buildweek_shadow", LIVE = "buildweek";
const hours = t => (t ? Math.round((Date.now() - new Date(t)) / 36e5 * 10) / 10 : null);
const tally = rows => rows.reduce((m, r) => (m[r.source] = (m[r.source] || 0) + 1, m), {});

/** Problems: the live copy older than maxAgeHours, or a section more than maxDrift apart from the old one. */
export async function compare(db, { maxAgeHours = 36, maxDrift = 0.05 } = {}) {
  const report = { files: [], problems: [], notes: [] };
  for (const file of Object.keys(FILES)) {
    const [old, live] = await Promise.all([readFile({ db, schema: OLD }, file), readFile({ db, schema: LIVE }, file)]);
    const entry = { file, old: { ageHours: old ? hours(old.refreshedAt) : null }, new: { ageHours: live ? hours(live.refreshedAt) : null }, sections: [] };
    report.files.push(entry);
    if (!live) { report.problems.push(`${file}: no live copy`); continue; }
    // The run finishes without the AI model when it can't be used, so say so here: this task's failure is the alert.
    if (file === "agent" && live.json.ai_error) report.problems.push(`agent: the last run could not use the AI model (${live.json.ai_error})`);
    if (entry.new.ageHours > maxAgeHours) report.problems.push(`${file}: the live copy is ${entry.new.ageHours} h old (limit ${maxAgeHours})`);
    if (!old) { report.problems.push(`${file}: no copy from the old pipeline to compare with`); continue; }
    // A stale baseline makes "no drift" meaningless, so it is a problem too, not a pass.
    if (entry.old.ageHours > maxAgeHours) report.problems.push(`${file}: the old pipeline's copy is ${entry.old.ageHours} h old (limit ${maxAgeHours}), so there is nothing current to compare with`);
    const a = split(file, old.json).rows, b = split(file, live.json).rows;
    for (const section of FILES[file].sections) {
      const x = a.filter(r => r.section === section), y = b.filter(r => r.section === section);
      const xs = new Set(x.map(r => r.key)), ys = new Set(y.map(r => r.key));
      const onlyOld = x.filter(r => !ys.has(r.key)).map(r => r.key), onlyNew = y.filter(r => !xs.has(r.key)).map(r => r.key);
      const drift = x.length ? Math.abs(y.length - x.length) / x.length : (y.length ? 1 : 0);
      entry.sections.push({ section: section || file, old: x.length, new: y.length, drift, onlyOld, onlyNew, bySource: { old: tally(x), new: tally(y) } });
      if (drift > maxDrift) report.problems.push(`${file}/${section || "list"}: ${x.length} rows old, ${y.length} live (${(drift * 100).toFixed(1)}% apart, limit ${maxDrift * 100}%)`);
    }
  }
  return report;
}

export function print(report, log = console.log) {
  log(`Old = ${OLD} (GitHub workflow). New = ${LIVE} (Trigger.dev, live).`);
  for (const f of report.files) {
    log(`\n${f.file}   old: ${f.old.ageHours ?? "missing"}${f.old.ageHours == null ? "" : " h old"}   new: ${f.new.ageHours ?? "missing"}${f.new.ageHours == null ? "" : " h old"}`);
    for (const s of f.sections) {
      log(`  ${s.section}: ${s.old} old, ${s.new} new; ${s.onlyOld.length} only in old, ${s.onlyNew.length} only in new`);
      const names = [...new Set([...Object.keys(s.bySource.old), ...Object.keys(s.bySource.new)])];
      const differing = names.filter(n => (s.bySource.old[n] || 0) !== (s.bySource.new[n] || 0));
      log(`    sources: ${names.length}, ${differing.length} with different counts${differing.length ? ": " + differing.map(n => `${n} ${s.bySource.old[n] || 0}→${s.bySource.new[n] || 0}`).join(", ") : ""}`);
      for (const k of s.onlyOld.slice(0, 8)) log(`    only old: ${k}`);
      for (const k of s.onlyNew.slice(0, 8)) log(`    only new: ${k}`);
    }
  }
  for (const n of report.notes) log(`note: ${n}`);
  log(report.problems.length ? `\nPROBLEMS:\n- ${report.problems.join("\n- ")}` : "\nNo problems.");
}
