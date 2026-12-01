// Remove QB Chem from the irobotxsite Firebase project.
// Deletes only names that match the QB Chem functions, secrets, collections,
// storage objects, and hosting channels. Never prints secret values.
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const PROJECT = "irobotxsite";
const REGION = "us-central1";
const BOX = "irobotx-agent@irobotxsite.iam.gserviceaccount.com";
const BUCKETS = ["irobotxsite.firebasestorage.app", "irobotxsite.appspot.com"];
const FUNCTIONS = ["qbChemApi", "qbChemOAuthCallback"];

export function isQbChemCollection(name) {
  return /^qbChem[A-Za-z0-9]*$/.test(name);
}
export function isQbChemSecret(resource) {
  const name = String(resource).split("/").pop();
  return /^(QBO_[A-Z0-9_]+|QBCHEM_[A-Z0-9_]+)$/.test(name);
}
export function isQbChemFunction(name) {
  return FUNCTIONS.includes(name);
}
export function isQbChemChannel(id) {
  return id !== "live" && /(^|[^a-z])qb[-_]?chem([^a-z]|$)/i.test(id);
}
export function isQbChemObject(name) {
  return /^(qbChem|qbchem|qb-chem|qb_chem)(\/|$)/.test(name);
}

const token = () => {
  try {
    const value = execFileSync(
      "gcloud",
      ["auth", "print-access-token", `--impersonate-service-account=${BOX}`],
      { encoding: "utf8" },
    ).trim();
    console.log("Using the operator service account");
    return value;
  } catch {
    console.log("Impersonation was refused; using the deploy account");
    return execFileSync("gcloud", ["auth", "print-access-token"], { encoding: "utf8" }).trim();
  }
};

async function api(access, url, method = "GET", body) {
  const response = await fetch(url, {
    method,
    headers: { Authorization: `Bearer ${access}`, "Content-Type": "application/json" },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  if (!response.ok && response.status !== 404 && response.status !== 403) {
    const status = data?.error?.status || response.status;
    throw new Error(`${method} ${url.split("?")[0]} failed (${status})`);
  }
  return { status: response.status, data };
}

function outcome(status) {
  if (status === 404) return "absent";
  if (status === 403) return "blocked";
  return "deleted";
}

async function removeFunctions(access, report) {
  for (const name of FUNCTIONS) {
    const base = `https://cloudfunctions.googleapis.com/v2/projects/${PROJECT}/locations/${REGION}/functions/${name}`;
    const existing = await api(access, base);
    if (existing.status === 404) {
      report.functions.push({ name, result: "absent" });
      continue;
    }
    const removed = await api(access, base, "DELETE");
    if (removed.status === 403 || removed.status === 404) {
      report.functions.push({ name, result: outcome(removed.status) });
      continue;
    }
    const operation = removed.data?.name;
    let failed = false;
    if (operation) {
      for (let attempt = 0; attempt < 30; attempt++) {
        const done = await api(access, `https://cloudfunctions.googleapis.com/v2/${operation}`);
        if (done.data?.done) {
          if (done.data.error) {
            report.functions.push({ name, result: done.data.error.status || "error" });
            failed = true;
          }
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, 2000));
      }
    }
    if (failed) continue;
    if (!report.functions.some((item) => item.name === name)) report.functions.push({ name, result: "deleted" });
  }
}

async function removeSecrets(access, report) {
  let page = "";
  const found = [];
  do {
    const url = new URL(`https://secretmanager.googleapis.com/v1/projects/${PROJECT}/secrets`);
    url.searchParams.set("pageSize", "100");
    if (page) url.searchParams.set("pageToken", page);
    const listed = await api(access, url);
    for (const secret of listed.data?.secrets || []) {
      if (isQbChemSecret(secret.name)) found.push(secret.name);
    }
    page = listed.data?.nextPageToken || "";
  } while (page);
  for (const name of found) {
    const label = name.split("/").pop();
    const versions = await api(access, `https://secretmanager.googleapis.com/v1/${name}/versions?pageSize=20`);
    if (versions.status !== 403) {
      for (const version of versions.data?.versions || []) {
        if (version.state === "DESTROYED") continue;
        await api(access, `https://secretmanager.googleapis.com/v1/${version.name}:destroy`, "POST", {});
      }
    }
    const removed = await api(access, `https://secretmanager.googleapis.com/v1/${name}`, "DELETE");
    report.secrets.push({ name: label, result: outcome(removed.status) });
  }
}

async function listCollections(access, parent) {
  const listed = await api(
    access,
    `https://firestore.googleapis.com/v1/${parent}:listCollectionIds`,
    "POST",
    { pageSize: 300 },
  );
  return listed.data?.collectionIds || [];
}

async function deleteDocument(access, name) {
  for (const id of await listCollections(access, name)) {
    const nested = await deleteCollection(access, `${name}/${id}`);
    if (nested.blocked) return { blocked: true };
  }
  const removed = await api(access, `https://firestore.googleapis.com/v1/${name}`, "DELETE");
  return { blocked: removed.status === 403 };
}

async function deleteCollection(access, path) {
  let removed = 0;
  let page = "";
  let blocked = false;
  do {
    const url = new URL(`https://firestore.googleapis.com/v1/${path}`);
    url.searchParams.set("pageSize", "100");
    if (page) url.searchParams.set("pageToken", page);
    const listed = await api(access, url);
    if (listed.status === 403) return { removed, blocked: true };
    const documents = listed.data?.documents || [];
    for (const document of documents) {
      const result = await deleteDocument(access, document.name);
      if (result.blocked) return { removed, blocked: true };
      removed += 1;
    }
    page = listed.data?.nextPageToken || "";
  } while (page);
  return { removed, blocked };
}

async function removeFirestore(access, report) {
  const root = `projects/${PROJECT}/databases/(default)/documents`;
  const known = ["qbChemItems", "qbChemRecipes", "qbChemRuns", "qbChemSyncLog", "qbChemOAuthStates", "qbChemConfig"];
  let discovered = [];
  try {
    discovered = (await listCollections(access, root)).filter(isQbChemCollection);
  } catch (error) {
    console.log(`Could not list root collections (${error.message})`);
  }
  const ids = [...new Set([...known, ...discovered])].filter(isQbChemCollection).sort();
  for (const id of ids) {
    const result = await deleteCollection(access, `${root}/${id}`);
    report.firestore.push({
      collection: id,
      documents: result.removed,
      result: result.blocked ? "blocked" : "cleared",
    });
  }
}

async function removeStorage(access, report) {
  for (const bucket of BUCKETS) {
    for (const prefix of ["qbChem", "qbchem", "qb-chem", "qb_chem"]) {
      let page = "";
      do {
        const url = new URL(`https://storage.googleapis.com/storage/v1/b/${bucket}/o`);
        url.searchParams.set("prefix", prefix);
        url.searchParams.set("maxResults", "200");
        if (page) url.searchParams.set("pageToken", page);
        const listed = await api(access, url);
        if (listed.status === 404) break;
        if (listed.status === 403) {
          report.storage.push({ bucket, result: "blocked" });
          break;
        }
        for (const item of listed.data?.items || []) {
          if (!isQbChemObject(item.name)) continue;
          const objectUrl = new URL(`https://storage.googleapis.com/storage/v1/b/${bucket}/o/${encodeURIComponent(item.name)}`);
          await api(access, objectUrl, "DELETE");
          report.storage.push(`${bucket}/${item.name}`);
        }
        page = listed.data?.nextPageToken || "";
      } while (page);
    }
  }
}

async function removeChannels(access, report) {
  const listed = await api(access, `https://firebasehosting.googleapis.com/v1beta1/sites/${PROJECT}/channels`);
  if (listed.status === 403) {
    report.channels.push({ result: "blocked" });
    return;
  }
  for (const channel of listed.data?.channels || []) {
    const id = channel.name?.split("/").pop() || "";
    if (!isQbChemChannel(id)) continue;
    await api(access, `https://firebasehosting.googleapis.com/v1beta1/${channel.name}`, "DELETE");
    report.channels.push(id);
  }
}

async function main() {
  const access = token();
  const report = { functions: [], secrets: [], firestore: [], storage: [], channels: [] };
  await removeFunctions(access, report);
  await removeSecrets(access, report);
  await removeFirestore(access, report);
  await removeStorage(access, report);
  await removeChannels(access, report);
  console.log(JSON.stringify(report, null, 2));
  const blockedFunctions = report.functions.filter((item) => item.result !== "absent" && item.result !== "deleted");
  if (blockedFunctions.length) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error.message || "QB Chem removal failed");
    process.exit(1);
  });
}
