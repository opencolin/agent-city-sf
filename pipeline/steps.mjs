// The jobs, as steps that work the same wherever they run. A Trigger.dev task and the local runner both
// call these and differ only in how they start Python (`runPython(script, env)`).
//
// Each job: put the current copy of its files in a scratch folder, run the existing Python script on that
// folder (the same code the GitHub workflow runs on public/), then load what it wrote into the database.
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { readFile, siteFile, writeFile } from "./store.mjs";

export const JOBS = {
  "daily-agent": { script: "scripts/daily_agent.py", files: ["events", "social", "agent"] },
  colinslist: { script: "scripts/fetch_colinslist.py", files: ["colinslist"] },
};

export async function runJob(name, target, runPython, log = console.log) {
  const job = JOBS[name];
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), `buildweek-${name}-`));
  try {
    for (const file of job.files) {
      // Start from our own copy; the first run starts from what the site serves today.
      const mine = await readFile(target, file);
      const start = mine ? mine.json : (await siteFile(file)).json;
      log(`${file}: starting from ${mine ? `${target.schema}, refreshed ${mine.refreshedAt.toISOString()}` : "the live site's copy"}`);
      await fs.writeFile(path.join(dir, `${file}.json`), JSON.stringify(start));
    }
    await runPython(job.script, { BUILDWEEK_DATA_DIR: dir });
    const written = {};
    for (const file of job.files) {
      const json = JSON.parse(await fs.readFile(path.join(dir, `${file}.json`), "utf8"));
      written[file] = await writeFile(target, file, json);
      log(`${file}: ${written[file]} rows written to ${target.schema}`);
    }
    return written;
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}
