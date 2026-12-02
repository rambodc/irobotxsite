import { getStorage } from "firebase-admin/storage";
import { STUDIO_BUCKET, nextGenerationCount, releasedCount, studioStoragePath } from "./lyria.js";
import { identityToken, splitWithDemucs } from "./demucs.js";
import {
  DAILY_SPLIT_CAP,
  SPLIT_CAP_MESSAGE,
  SPLIT_TIMEOUT,
  SPLIT_UNAVAILABLE,
  SPLIT_UNCONFIGURED,
  STEM_NAMES,
  demucsOrigin,
  isLyriaObject,
  stemStoragePath,
} from "./stems.js";

async function reserve(db, FieldValue, uid, today) {
  const ref = db.doc(`studioSplits/${uid}`);
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const decision = nextGenerationCount(snap.exists ? snap.data() : null, today, DAILY_SPLIT_CAP);
    if (!decision.allowed) {
      const error = new Error(SPLIT_CAP_MESSAGE);
      error.code = "resource-exhausted";
      throw error;
    }
    tx.set(ref, { day: today, count: decision.count, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  });
  return ref;
}

async function release(db, ref, today) {
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const data = snap.exists ? snap.data() : null;
    if (!data || data.day !== today) return;
    tx.set(ref, { count: releasedCount(data, today) }, { merge: true });
  });
}

export async function loadOwnedLyriaClip(bucket, uid, clipId) {
  try {
    studioStoragePath(uid, clipId, "mp3");
  } catch {
    const error = new Error("Choose a generated clip to split.");
    error.code = "invalid-argument";
    throw error;
  }
  for (const extension of ["mp3", "wav"]) {
    const file = bucket.file(studioStoragePath(uid, clipId, extension));
    const [exists] = await file.exists();
    if (!exists) continue;
    const [metadata] = await file.getMetadata();
    if (!isLyriaObject(metadata, uid)) {
      const error = new Error("Only clips generated with Lyria can be split.");
      error.code = "permission-denied";
      throw error;
    }
    const [bytes] = await file.download();
    if (!bytes?.length || bytes.length > 8_000_000) {
      const error = new Error("That clip is too large to split.");
      error.code = "invalid-argument";
      throw error;
    }
    return bytes;
  }
  const missing = new Error("That generated clip could not be found.");
  missing.code = "not-found";
  throw missing;
}

async function storeStems(bucket, uid, clipId, stems) {
  const saved = [];
  for (const stem of stems) {
    const storagePath = stemStoragePath(uid, clipId, stem.name);
    await bucket.file(storagePath).save(stem.bytes, {
      resumable: false,
      contentType: "audio/wav",
      metadata: {
        cacheControl: "private,max-age=86400",
        metadata: { owner: uid, sourceClip: clipId, stem: stem.name, model: "htdemucs_6s" },
      },
    });
    saved.push({
      name: stem.name,
      storagePath,
      contentType: "audio/wav",
      duration: stem.duration,
    });
  }
  return saved;
}

async function defaultSplit(audio) {
  const origin = demucsOrigin(process.env.STUDIO_DEMUCS_URL);
  if (!origin) return { kind: "unconfigured", status: 0 };
  const token = await identityToken(origin);
  return splitWithDemucs({ origin, audio, token });
}

/** Signed-in owner, 20 splits per UTC day. The GPU service is not public. */
export function createSplitStudioClip({
  onCall,
  HttpsError,
  current,
  db,
  options,
  FieldValue,
  bucketFor = () => getStorage().bucket(STUDIO_BUCKET),
  runSplit = defaultSplit,
}) {
  return onCall(options, async (request) => {
    const { uid } = await current(request);
    const clipId = typeof request.data?.clipId === "string" ? request.data.clipId : "";
    let audio;
    try {
      audio = await loadOwnedLyriaClip(bucketFor(), uid, clipId);
    } catch (error) {
      throw new HttpsError(error.code || "invalid-argument", error.message || "Choose a generated clip to split.");
    }
    const today = new Date().toISOString().slice(0, 10);
    let ref;
    try {
      ref = await reserve(db, FieldValue, uid, today);
    } catch (error) {
      if (error instanceof HttpsError) throw error;
      if (error.code === "resource-exhausted" || error.message === SPLIT_CAP_MESSAGE) {
        throw new HttpsError("resource-exhausted", SPLIT_CAP_MESSAGE);
      }
      console.error("Studio split cap failed", { code: error.code || "internal" });
      throw new HttpsError("unavailable", SPLIT_UNAVAILABLE);
    }
    try {
      const outcome = await runSplit(audio);
      if (outcome.kind === "unconfigured") throw new HttpsError("failed-precondition", SPLIT_UNCONFIGURED);
      if (outcome.kind === "timeout") throw new HttpsError("deadline-exceeded", SPLIT_TIMEOUT);
      if (outcome.kind === "rejected") throw new HttpsError("invalid-argument", "That clip could not be split. Try another generated clip.");
      if (outcome.kind !== "stems" || outcome.stems?.length !== STEM_NAMES.length) {
        console.error("Studio split upstream failed", { status: outcome.status || 0, kind: outcome.kind || "unknown" });
        throw new HttpsError("unavailable", SPLIT_UNAVAILABLE);
      }
      const stems = await storeStems(bucketFor(), uid, clipId, outcome.stems);
      return { clipId, stems };
    } catch (error) {
      await release(db, ref, today).catch((releaseError) => {
        console.error("Studio split refund failed", { code: releaseError.code || "unknown" });
      });
      if (error instanceof HttpsError) throw error;
      console.error("Studio split failed", { code: error.code || "internal" });
      throw new HttpsError("unavailable", SPLIT_UNAVAILABLE);
    }
  });
}
