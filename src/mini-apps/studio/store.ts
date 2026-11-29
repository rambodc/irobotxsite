import type { Project } from "./model";

const DB_NAME = "pulse-studio";
const DB_VERSION = 1;

export interface StoredFile {
  id: string;
  name: string;
  type: string;
  data: ArrayBuffer;
}

interface StoredProject {
  project: Project;
  savedAt: number;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains("meta")) db.createObjectStore("meta");
      if (!db.objectStoreNames.contains("assets")) db.createObjectStore("assets");
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function loadStored(): Promise<{ project: Project; files: StoredFile[] } | null> {
  const db = await openDb();
  try {
    const meta = await requestToPromise(
      db.transaction("meta").objectStore("meta").get("current") as IDBRequest<StoredProject | undefined>,
    );
    if (!meta?.project) return null;
    const files = await requestToPromise(
      db.transaction("assets").objectStore("assets").getAll() as IDBRequest<StoredFile[]>,
    );
    return { project: meta.project, files };
  } finally {
    db.close();
  }
}

export async function saveStored(project: Project, files: StoredFile[]): Promise<void> {
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(["meta", "assets"], "readwrite");
      tx.objectStore("meta").put({ project, savedAt: Date.now() } satisfies StoredProject, "current");
      const assets = tx.objectStore("assets");
      assets.clear();
      for (const file of files) assets.put(file, file.id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export async function clearStored(): Promise<void> {
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(["meta", "assets"], "readwrite");
      tx.objectStore("meta").delete("current");
      tx.objectStore("assets").clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}
