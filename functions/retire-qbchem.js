// One-shot wipe of QB Chem data. The production job calls this, then deletes the function.
import { getFirestore } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import { onRequest } from "firebase-functions/v2/https";
import { SecretManagerServiceClient } from "@google-cloud/secret-manager";

const COLLECTIONS = ["qbChemItems", "qbChemRecipes", "qbChemRuns", "qbChemSyncLog", "qbChemOAuthStates", "qbChemConfig"];
const BUCKETS = ["irobotxsite.firebasestorage.app", "irobotxsite.appspot.com"];
const PREFIXES = ["qbChem", "qbchem", "qb-chem", "qb_chem"];
const SECRETS = ["QBO_CLIENT_ID", "QBO_CLIENT_SECRET"];

async function wipeCollection(db, name) {
  const count = (await db.collection(name).count().get()).data().count;
  if (count > 0) await db.recursiveDelete(db.collection(name));
  return count;
}

async function wipeStorage() {
  const removed = [];
  for (const name of BUCKETS) {
    const bucket = getStorage().bucket(name);
    for (const prefix of PREFIXES) {
      let files = [];
      try {
        [files] = await bucket.getFiles({ prefix });
      } catch (error) {
        if (error.code === 404) continue;
        removed.push({ bucket: name, result: "blocked" });
        break;
      }
      for (const file of files) {
        if (!/^(qbChem|qbchem|qb-chem|qb_chem)(\/|$)/.test(file.name)) continue;
        await file.delete();
        removed.push(`${name}/${file.name}`);
      }
    }
  }
  return removed;
}

async function wipeSecrets() {
  const client = new SecretManagerServiceClient();
  const results = [];
  for (const id of SECRETS) {
    const name = `projects/irobotxsite/secrets/${id}`;
    try {
      await client.deleteSecret({ name });
      results.push({ name: id, result: "deleted" });
    } catch (error) {
      const code = error.code === 5 ? "absent" : error.code === 7 ? "blocked" : "error";
      results.push({ name: id, result: code });
    }
  }
  return results;
}

export const retireQbChem = onRequest(
  { region: "us-central1", invoker: "public", timeoutSeconds: 300, memory: "512MiB", maxInstances: 1 },
  async (req, res) => {
    if (!process.env.RETIRE_TOKEN || req.get("x-retire-token") !== process.env.RETIRE_TOKEN) {
      res.status(404).send("Not found");
      return;
    }
    const db = getFirestore();
    const firestore = [];
    for (const name of COLLECTIONS) firestore.push({ collection: name, documents: await wipeCollection(db, name) });
    const storage = await wipeStorage();
    const secrets = await wipeSecrets();
    res.json({ firestore, storage, secrets });
  },
);
