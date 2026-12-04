// The old pipeline: the same steps the Trigger.dev tasks run, started by the GitHub workflow (or by hand),
// writing the shadow copy. It runs as bw_shadow, which cannot write the live data, and as nobody else.
//   set -a; . ./.env.local; set +a; node pipeline/local.mjs [daily-agent] [colinslist] [compare]
import { spawn } from "node:child_process";
import { compare, print } from "./compare.mjs";
import { JOBS, runJob } from "./steps.mjs";
import { connect } from "./store.mjs";

const LOGIN = "bw_shadow";
const PYTHON = process.env.PYTHON_BIN_PATH || "python3";
const runPython = (script, env) => new Promise((resolve, reject) => {
  // Python gets the keys it needs and the data folder, not the database address.
  const { BUILDWEEK_PIPELINE_DATABASE_URL, BUILDWEEK_READ_DATABASE_URL, BUILDWEEK_LIVE_DATABASE_URL, ...rest } = process.env;
  const child = spawn(PYTHON, [script], { env: { ...rest, ...env }, stdio: "inherit" });
  child.on("error", reject);
  child.on("exit", code => (code ? reject(new Error(`${script} exited with ${code}`)) : resolve()));
});

const wanted = process.argv.slice(2).length ? process.argv.slice(2) : [...Object.keys(JOBS), "compare"];
const target = await connect(LOGIN);
try {
  for (const name of wanted) {
    if (name === "compare") { const r = await compare(target.db); print(r); if (r.problems.length) process.exitCode = 1; continue; }
    const t = Date.now();
    console.log(`\n== ${name}`);
    await runJob(name, target, runPython);
    console.log(`== ${name} done in ${Math.round((Date.now() - t) / 1000)} s`);
  }
} finally { await target.db.end(); }
