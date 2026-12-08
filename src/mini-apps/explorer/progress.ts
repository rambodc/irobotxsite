import { doc, getDoc, serverTimestamp, setDoc } from "firebase/firestore";
import { db } from "../../firebaseClient";
import { METHOD_IDS, STAGE_IDS, type ExplorerState, type MethodId, type StageId } from "./types";

const NOTES_MAX = 2000;

function isStage(value: unknown): value is StageId {
  return typeof value === "string" && (STAGE_IDS as readonly string[]).includes(value);
}

function isMethod(value: unknown): value is MethodId {
  return typeof value === "string" && (METHOD_IDS as readonly string[]).includes(value);
}

function numberIn(value: unknown, min: number, max: number) {
  return typeof value === "number" && Number.isFinite(value) && value >= min && value <= max
    ? value
    : null;
}

export function parseExplorerState(value: unknown): ExplorerState | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  const year = numberIn(record.year, 0, 10);
  const drill = numberIn(record.drill, 0, 1);
  const steer = numberIn(record.steer, -1, 1);
  if (
    !isStage(record.stage) ||
    typeof record.paused !== "boolean" ||
    typeof record.cutaway !== "boolean" ||
    !isMethod(record.method) ||
    year == null ||
    drill == null ||
    steer == null ||
    typeof record.flowOn !== "boolean" ||
    typeof record.notes !== "string" ||
    record.notes.length > NOTES_MAX
  ) {
    return null;
  }
  return {
    stage: record.stage,
    paused: record.paused,
    cutaway: record.cutaway,
    method: record.method,
    year: Math.round(year),
    drill,
    steer,
    flowOn: record.flowOn,
    notes: record.notes,
  };
}

export async function loadExplorerState(uid: string) {
  const snap = await getDoc(doc(db, "users", uid, "explorer", "state"));
  if (!snap.exists()) return null;
  return parseExplorerState(snap.data());
}

export async function saveExplorerState(uid: string, state: ExplorerState) {
  const notes = state.notes.slice(0, NOTES_MAX);
  await setDoc(doc(db, "users", uid, "explorer", "state"), {
    stage: state.stage,
    paused: state.paused,
    cutaway: state.cutaway,
    method: state.method,
    year: Math.round(state.year),
    drill: state.drill,
    steer: state.steer,
    flowOn: state.flowOn,
    notes,
    updatedAt: serverTimestamp(),
  });
}
