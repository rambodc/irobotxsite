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
  if (!response.ok && response.status !== 404) {
    const status = data?.error?.status || response.status;
    throw new Error(`${method} ${url.split("?")[0]} failed (${status})`);
  }
  return { status: response.status, data };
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
    const op = removed.data?.name;
    if (op) {
      for (let attempt = 0; attempt < 30; attempt++) {
        const done = await api(access, `https://cloudfunctions.googleapis.com/v2/${op}`);
        if (done.data?.done) {
          if (done.data.error) throw new Error(`Deleting ${name} failed (${done.data.error.status || "error"})`);
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, 2000));
      }
    }
    report.functions.push({ name, result: "deleted" });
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
    await api(access, `https://secretmanager.googleapis.com/v1/${name}`, "DELETE");
    report.secrets.push(name.split("/").pop());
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
    await deleteCollection(access, `${name}/${id}`);
  }
  await api(access, `https://firestore.googleapis.com/v1/${name}`, "DELETE");
}

async function deleteCollection(access, path) {
  let removed = 0;
  let page = "";
  do {
    const url = new URL(`https://firestore.googleapis.com/v1/${path}`);
    url.searchParams.set("pageSize", "100");
    if (page) url.searchParams.set("pageToken", page);
    const listed = await api(access, url);
    const documents = listed.data?.documents || [];
    for (const document of documents) {
      await deleteDocument(access, document.name);
      removed += 1;
    }
    page = listed.data?.nextPageToken || "";
  } while (page);
  return removed;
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
    const count = await deleteCollection(access, `${root}/${id}`);
    report.firestore.push({ collection: id, documents: count });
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
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error.message || "QB Chem removal failed");
    process.exit(1);
  });
}
