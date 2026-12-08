// Writes placeholder Oil Sands Well Explorer copy to Firestore.
// Does not touch user progress. Re-running overwrites the six stage documents.
//
//   node scripts/seed-explorer.mjs              # project irobotxsite, gcloud user
//   node scripts/seed-explorer.mjs --emulator   # demo-irobotx on 127.0.0.1:8080
//   node scripts/seed-explorer.mjs --dry-run
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";

const require = createRequire(new URL("../functions/package.json", import.meta.url));
const { initializeApp } = require("firebase-admin/app");
const { getFirestore } = require("firebase-admin/firestore");

const dryRun = process.argv.includes("--dry-run");
const emulator = process.argv.includes("--emulator");
const content = JSON.parse(
  readFileSync(new URL("../src/mini-apps/explorer/fallback.json", import.meta.url), "utf8"),
);

if (emulator) process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8080";
initializeApp(
  emulator
    ? { projectId: "demo-irobotx" }
    : {
        projectId: "irobotxsite",
        credential: {
          getAccessToken: async () => ({
            access_token: execFileSync("gcloud", ["auth", "print-access-token"], {
              encoding: "utf8",
            }).trim(),
            expires_in: 3500,
          }),
        },
      },
);

const db = getFirestore();
for (const [id, value] of Object.entries(content)) {
  if (dryRun) {
    console.log(`would write explorer/${id}`);
    continue;
  }
  await db.doc(`explorer/${id}`).set(value);
  console.log(`seeded explorer/${id}`);
}
if (dryRun) console.log("Dry run only. Nothing was written.");
