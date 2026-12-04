import { python } from "@trigger.dev/python";
import { logger, schedules } from "@trigger.dev/sdk";
import { compare, print } from "../pipeline/compare.mjs";
import { runJob } from "../pipeline/steps.mjs";
import { connect } from "../pipeline/store.mjs";

// The login these tasks run as. A task connected as anyone else stops before doing anything.
// bw_live writes the live copy (schema buildweek): it can change rows but not drop or alter tables.
// To undo the switch-over, see pipeline/README.md.
const LOGIN = "bw_live";

// Python gets the data folder and the API keys already in the environment, but not the database address.
const runPython = async (script: string, env: Record<string, string>) => {
  const result = await python.runScript(`./${script}`, [], {
    env: { ...env, BUILDWEEK_PIPELINE_DATABASE_URL: "", BUILDWEEK_LIVE_DATABASE_URL: "" },
  });
  for (const line of result.stdout.split("\n").filter(Boolean)) logger.info(line);
};

const job = (name: "daily-agent" | "colinslist") => async () => {
  const target = await connect(LOGIN);
  try {
    logger.info(`connected as ${target.login}, writing ${target.schema}`);
    return await runJob(name, target, runPython, (m: string) => logger.info(m));
  } finally {
    await target.db.end();
  }
};

// Events, social posts and the run report. The GitHub workflow (now the shadow pipeline) runs at 12:20 UTC;
// this runs 90 minutes later so the two don't hit eventhunt.ai's hourly limit together.
export const dailyAgent = schedules.task({
  id: "daily-agent",
  cron: "50 13 * * *",
  queue: { concurrencyLimit: 1 },
  run: job("daily-agent"),
});

// The bounties, jobs and startup programs shown from colinslist.org.
export const colinslist = schedules.task({
  id: "colinslist",
  cron: "10 14 * * *",
  queue: { concurrencyLimit: 1 },
  run: job("colinslist"),
});

// Old pipeline against live. Fails when the live copy is over 36 hours old or more than 5% apart from
// the old pipeline's copy, so a failed-run alert covers both.
export const dailyCompare = schedules.task({
  id: "daily-compare",
  cron: "30 14 * * *",
  retry: { maxAttempts: 1 },
  run: async () => {
    const target = await connect(LOGIN);
    try {
      const report = await compare(target.db);
      print(report, (m: string) => logger.info(m));
      if (report.problems.length) throw new Error(`compare found ${report.problems.length} problem(s): ${report.problems.join("; ")}`);
      return (report.files as any[]).map(f => ({ file: f.file, sections: f.sections.map((s: any) => ({ section: s.section, old: s.old, new: s.new })) }));
    } finally {
      await target.db.end();
    }
  },
});
