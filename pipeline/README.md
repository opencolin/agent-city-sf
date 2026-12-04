# The data pipeline

The site's data files (events, colinslist, agent, social) live in Postgres and are served at their old
addresses (`/events.json` and so on) by `api/data.js`.

| | Runs on | Login | Writes |
|---|---|---|---|
| Live pipeline | Trigger.dev (`trigger/jobs.ts`), daily 13:50 and 14:10 UTC | `bw_live` | schema `buildweek` |
| Old pipeline | GitHub workflow (`pipeline/local.mjs`), daily 12:20 UTC | `bw_shadow` | schema `buildweek_shadow` |
| Compare | Trigger.dev `daily-compare`, daily 14:30 UTC | `bw_live` | nothing |
| Website | Vercel (`api/data.js`) | `bw_reader` | nothing |

Each run checks the login it connected as and stops if it is any other. `bw_live` can change rows but
owns nothing, so it cannot drop or alter tables. `bw_shadow` gets "permission denied" writing the live
copy (`node pipeline/prove.mjs` shows it). Tables are created once by the owner (`pipeline/setup.mjs`).

`daily-compare` fails when the live copy is over 36 hours old or a section is more than 5% apart from
the old pipeline's copy, so one "any run failing" alert on Trigger.dev covers both.

## Undo the switch-over

Quick, no deploy: in Vercel, set `BUILDWEEK_DATA_FROM=file` for Production and redeploy. The site then
serves the committed copies in `public/fallback/` (as they were at switch-over).

Full: revert the switch-over commit on `main`. That puts the data files back in `public/`, removes the
rewrites, and restores the workflow that commits fresh files every day. Then in `trigger/jobs.ts` set
`LOGIN` back to `"bw_shadow"`, in `trigger.config.ts` set `DATABASE` back to
`"BUILDWEEK_PIPELINE_DATABASE_URL"`, and deploy (`npx trigger.dev deploy`), so Trigger.dev stops
writing the live copy.

## By hand

    set -a; . ./.env.local; set +a
    node pipeline/verify.mjs             # what the old pipeline last wrote, and the comparison
    node pipeline/verify.mjs buildweek   # the same for the live copy
    node pipeline/prove.mjs              # what each login may and may not do
