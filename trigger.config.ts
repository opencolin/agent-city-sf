import { syncEnvVars } from "@trigger.dev/build/extensions/core";
import { pythonExtension } from "@trigger.dev/python/extension";
import { defineConfig } from "@trigger.dev/sdk";

// The one database address the tasks need. Everything else (API keys) is added by hand in the dashboard.
const DATABASE = "BUILDWEEK_PIPELINE_DATABASE_URL";

export default defineConfig({
  project: "proj_opyrqmreihdmddfjqqzb",
  runtime: "node",
  dirs: ["./trigger"],
  maxDuration: 1800, // seconds; the daily agent takes 4 to 8 minutes
  retries: { enabledInDev: false, default: { maxAttempts: 2, minTimeoutInMs: 60_000, maxTimeoutInMs: 300_000, factor: 2 } },
  build: {
    extensions: [
      // The existing job code, unchanged, and the one package it needs beyond the standard library.
      pythonExtension({
        scripts: ["./scripts/daily_agent.py", "./scripts/fetch_*.py", "./scripts/paths.py"],
        requirements: ["tzdata"],
      }),
      syncEnvVars(async () => {
        const value = process.env[DATABASE];
        if (!value) throw new Error(`${DATABASE} is not set: run  set -a; . ./.env.local; set +a  before deploying`);
        return [{ name: DATABASE, value, isSecret: true }];
      }),
    ],
  },
});
