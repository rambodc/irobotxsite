import { LYRIA_CLIP_MODEL, studioStoragePath } from "./lyria.js";

/** Demucs htdemucs_6s. The arrangement uses this order. */
export const STEM_NAMES = ["drums", "bass", "vocals", "guitar", "piano", "other"];
export const DAILY_SPLIT_CAP = 20;
export const SPLIT_CAP_MESSAGE = `You've used today's ${DAILY_SPLIT_CAP} stem splits. The limit resets at midnight UTC.`;
export const SPLIT_UNAVAILABLE = "Stem splitting didn't finish. Try again in a moment.";
export const SPLIT_TIMEOUT = "The split took too long and was stopped. Try again. A fresh start is slower, so a second try is usually quicker.";
export const SPLIT_UNCONFIGURED = "Stem splitting is not configured yet.";

export function stemStoragePath(uid, clipId, stem) {
  if (!STEM_NAMES.includes(stem)) {
    const error = new Error("That stem could not be stored.");
    error.code = "internal";
    throw error;
  }
  const source = studioStoragePath(uid, clipId, "mp3");
  return source.replace(/\/studio\/([^/]+)\.mp3$/, `/studio/stems/$1/${stem}.wav`);
}

/** Custom metadata written when the clip was generated. Uploads never get this marker. */
export function isLyriaObject(metadata, uid) {
  const custom = metadata?.metadata || {};
  return custom.model === LYRIA_CLIP_MODEL && custom.owner === uid;
}

export function demucsOrigin(value) {
  if (typeof value !== "string" || !value.trim()) return null;
  let url;
  try {
    url = new URL(value.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:") return null;
  return url.origin;
}

/** Standard 16-bit PCM header written by the Demucs service. */
export function wavDuration(bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length < 44) return null;
  if (bytes.toString("ascii", 0, 4) !== "RIFF" || bytes.toString("ascii", 8, 12) !== "WAVE") return null;
  const channels = bytes.readUInt16LE(22);
  const rate = bytes.readUInt32LE(24);
  const bits = bytes.readUInt16LE(34);
  if (!channels || !rate || bits !== 16) return null;
  const dataAt = bytes.indexOf("data");
  if (dataAt < 12 || dataAt + 8 > bytes.length) return null;
  const size = bytes.readUInt32LE(dataAt + 4);
  const frame = channels * 2;
  if (size < frame) return null;
  return size / frame / rate;
}
