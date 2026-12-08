import { doc, getDoc } from "firebase/firestore";
import { db } from "../../firebaseClient";
import fallbackFile from "./fallback.json";
import { METHOD_IDS, STAGE_IDS, type ExplorerContent, type MethodId, type StageCopy, type StageId } from "./types";

const LIMITS = {
  title: 80,
  kicker: 48,
  caption: 360,
  detail: 700,
  step: 160,
  steps: 6,
  hotspots: 6,
  hotspotId: 40,
  hotspotTitle: 80,
  hotspotBody: 500,
  method: 280,
};

function text(value: unknown, max: number) {
  return typeof value === "string" && value.trim().length > 0 && value.length <= max
    ? value.trim()
    : null;
}

function stepsOf(value: unknown) {
  if (!Array.isArray(value) || value.length > LIMITS.steps) return null;
  const steps: string[] = [];
  for (const item of value) {
    const step = text(item, LIMITS.step);
    if (!step) return null;
    steps.push(step);
  }
  return steps;
}

function hotspotsOf(value: unknown) {
  if (!Array.isArray(value) || value.length > LIMITS.hotspots) return null;
  const hotspots: StageCopy["hotspots"] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") return null;
    const record = item as Record<string, unknown>;
    const id = text(record.id, LIMITS.hotspotId);
    const title = text(record.title, LIMITS.hotspotTitle);
    const body = text(record.body, LIMITS.hotspotBody);
    if (!id || !title || !body) return null;
    hotspots.push({ id, title, body });
  }
  return hotspots;
}

function methodsOf(value: unknown) {
  if (value == null) return undefined;
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record);
  if (keys.some((key) => !METHOD_IDS.includes(key as MethodId))) return null;
  const methods: Partial<Record<MethodId, string>> = {};
  for (const key of METHOD_IDS) {
    if (!(key in record)) continue;
    const line = text(record[key], LIMITS.method);
    if (!line) return null;
    methods[key] = line;
  }
  return methods;
}

export function parseStageCopy(value: unknown): StageCopy | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  const allowed = new Set(["title", "kicker", "caption", "detail", "steps", "hotspots", "methods"]);
  if (Object.keys(record).some((key) => !allowed.has(key))) return null;
  const title = text(record.title, LIMITS.title);
  const kicker = text(record.kicker, LIMITS.kicker);
  const caption = text(record.caption, LIMITS.caption);
  const detail = text(record.detail, LIMITS.detail);
  const steps = stepsOf(record.steps);
  const hotspots = hotspotsOf(record.hotspots);
  const methods = methodsOf(record.methods);
  if (!title || !kicker || !caption || !detail || !steps || !hotspots || methods === null) return null;
  return { title, kicker, caption, detail, steps, hotspots, ...(methods ? { methods } : {}) };
}

function isStageId(id: string): id is StageId {
  return (STAGE_IDS as readonly string[]).includes(id);
}

export const FALLBACK_CONTENT = fallbackFile as ExplorerContent;

/** Firestore copy wins per stage when it matches the schema. Anything else keeps the bundled placeholder. */
export async function loadExplorerContent(): Promise<ExplorerContent> {
  const content: ExplorerContent = { ...FALLBACK_CONTENT };
  try {
    const snaps = await Promise.all(
      STAGE_IDS.map(async (id) => ({ id, snap: await getDoc(doc(db, "explorer", id)) })),
    );
    for (const { id, snap } of snaps) {
      if (!snap.exists()) continue;
      const parsed = parseStageCopy(snap.data());
      if (parsed && isStageId(id)) content[id] = parsed;
    }
  } catch {
    return { ...FALLBACK_CONTENT };
  }
  return content;
}
