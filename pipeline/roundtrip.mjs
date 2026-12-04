// Check: every data file survives being split into rows and joined back, byte for byte as JSON.
import fs from "node:fs";
import { FILES, join, split } from "./store.mjs";
for (const file of Object.keys(FILES)) {
  const json = JSON.parse(fs.readFileSync(new URL(`../public/${file}.json`, import.meta.url), "utf8"));
  const { doc, rows } = split(file, json);
  const same = JSON.stringify(join(file, doc, [...rows].reverse())) === JSON.stringify(json);
  console.log(`${file}: ${rows.length} rows, ${same ? "identical after the round trip" : "DIFFERENT"}`);
  if (!same) process.exitCode = 1;
}
