import { getStorage } from "firebase-admin/storage";
import {
  DAILY_GENERATION_CAP,
  LYRIA_CLIP_MODEL,
  STUDIO_BUCKET,
  nextGenerationCount,
  readClipRequest,
  releasedCount,
  requestLyriaClip,
  buildLyriaPrompt,
  studioStoragePath,
} from "./lyria.js";

const CAP_MESSAGE = `You've used today's ${DAILY_GENERATION_CAP} music generations. The limit resets at midnight UTC.`;
const BLOCKED_MESSAGE =
  "That prompt was blocked by the music safety filter. Try a different description.";
const UNAVAILABLE_MESSAGE = "The music service didn't respond. Try again in a moment.";

async function reserve(db, FieldValue, uid, today) {
  const ref = db.doc(`studioGenerations/${uid}`);
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const decision = nextGenerationCount(snap.exists ? snap.data() : null, today);
    if (!decision.allowed) {
      const error = new Error(CAP_MESSAGE);
      error.code = "resource-exhausted";
      throw error;
    }
    tx.set(
      ref,
      { day: today, count: decision.count, updatedAt: FieldValue.serverTimestamp() },
      { merge: true },
    );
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

/** Signed-in portal users only. The Gemini key is injected at deploy time and never leaves the server. */
export function createGenerateStudioClip({ onCall, HttpsError, current, db, options, FieldValue }) {
  return onCall(options, async (request) => {
    const { uid } = await current(request);
    let input;
    try {
      input = readClipRequest(request.data);
    } catch (error) {
      throw new HttpsError(error.code || "invalid-argument", error.message || "Write a short description of the clip you want.");
    }
    const today = new Date().toISOString().slice(0, 10);
    let ref;
    try {
      ref = await reserve(db, FieldValue, uid, today);
    } catch (error) {
      if (error instanceof HttpsError) throw error;
      if (error.code === "resource-exhausted" || error.message === CAP_MESSAGE) {
        throw new HttpsError("resource-exhausted", CAP_MESSAGE);
      }
      console.error("Studio generation cap failed", { code: error.code || "internal" });
      throw new HttpsError("unavailable", UNAVAILABLE_MESSAGE);
    }
    let refund = true;
    try {
      const key = typeof process.env.GEMINI_API_KEY === "string" ? process.env.GEMINI_API_KEY.trim() : "";
      if (!key) throw new HttpsError("failed-precondition", "Music generation is not configured yet.");
      const outcome = await requestLyriaClip(key, buildLyriaPrompt(input));
      if (outcome.kind === "blocked") {
        refund = false;
        throw new HttpsError("failed-precondition", BLOCKED_MESSAGE);
      }
      if (outcome.kind !== "audio") {
        console.error("Studio generation upstream failed", { status: outcome.status || 0 });
        throw new HttpsError("unavailable", UNAVAILABLE_MESSAGE);
      }
      const id = crypto.randomUUID();
      const extension = outcome.mimeType === "audio/wav" ? "wav" : "mp3";
      const storagePath = studioStoragePath(uid, id, extension);
      await getStorage().bucket(STUDIO_BUCKET).file(storagePath).save(outcome.bytes, {
        resumable: false,
        contentType: outcome.mimeType,
        metadata: {
          cacheControl: "private,max-age=86400",
          metadata: { owner: uid, model: LYRIA_CLIP_MODEL },
        },
      });
      refund = false;
      return {
        assetId: id,
        storagePath,
        contentType: outcome.mimeType,
        audioBase64: outcome.bytes.toString("base64"),
        loopBpm: input.bpm,
      };
    } catch (error) {
      if (refund) {
        await release(db, ref, today).catch((releaseError) => {
          console.error("Studio generation refund failed", { code: releaseError.code || "unknown" });
        });
      }
      if (error instanceof HttpsError) throw error;
      console.error("Studio generation failed", { code: error.code || "internal" });
      throw new HttpsError("unavailable", UNAVAILABLE_MESSAGE);
    }
  });
}
