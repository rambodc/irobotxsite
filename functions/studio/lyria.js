/** Lyria 3 Clip via the Gemini Interactions API.
 *  Docs: https://ai.google.dev/gemini-api/docs/music-generation
 *  The clip model always returns about 30 seconds of MP3. Calls are stateless (`store: false`).
 *  The API key stays in this module's caller and is never logged.
 */

export const LYRIA_CLIP_MODEL = "lyria-3-clip-preview";
export const LYRIA_URL = "https://generativelanguage.googleapis.com/v1beta/interactions";
/** Plain instrumental prompts for the post-deploy clip check. The preview filter sometimes refuses one of them. */
export const LYRIA_SMOKE_PROMPTS = [
  "A short original drum machine loop with a soft shaker and a round synth bass.",
  "Gentle electric piano chords with a quiet kick and hi-hat.",
  "Soft acoustic guitar strumming over a simple bass line.",
];
/** Successful generations and safety-blocked prompts count. Upstream failures are refunded. */
export const DAILY_GENERATION_CAP = 50;
export const STUDIO_BUCKET = "irobotxsite.firebasestorage.app";

const KEY_NAME =
  /^(?:C|C#|Db|D|D#|Eb|E|F|F#|Gb|G|G#|Ab|A|A#|Bb|B) (?:major|minor)$/;

function fail(code, message) {
  const error = new Error(message);
  error.code = code;
  throw error;
}

function clean(value, max, required) {
  if (value == null || value === "") {
    if (required) fail("invalid-argument", "Write a short description of the clip you want.");
    return "";
  }
  if (typeof value !== "string")
    fail("invalid-argument", "Write a short description of the clip you want.");
  const text = value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").trim();
  if (required && text.length < 3)
    fail("invalid-argument", "Write a short description of the clip you want.");
  if (text.length > max)
    fail("invalid-argument", "That description is too long. Shorten it and try again.");
  return text;
}

export function readClipRequest(data) {
  if (!data || typeof data !== "object")
    fail("invalid-argument", "Write a short description of the clip you want.");
  const prompt = clean(data.prompt, 800, true);
  const vocals = data.vocals === true;
  const lyrics = vocals ? clean(data.lyrics, 2000, false) : "";
  if (typeof data.bpm !== "number" || !Number.isFinite(data.bpm))
    fail("invalid-argument", "The project tempo could not be read. Set a BPM and try again.");
  const bpm = Math.min(300, Math.max(40, Math.round(data.bpm)));
  const key = typeof data.key === "string" && KEY_NAME.test(data.key.trim()) ? data.key.trim() : null;
  return { prompt, vocals, lyrics, bpm, key };
}

/** Prompt shape follows the Lyria guide: tempo, key, a 30-second clip, and an explicit vocal choice. */
export function buildLyriaPrompt({ prompt, vocals, lyrics, bpm, key }) {
  const lines = [
    prompt,
    `Play this at ${bpm} BPM${key ? ` in ${key}` : ""}. 30-second clip.`,
  ];
  if (vocals) {
    lines.push("Include vocals.");
    if (lyrics) lines.push("Use these lyrics:", lyrics);
  } else {
    lines.push("Instrumental only, no vocals.");
  }
  return lines.join("\n");
}

export function buildLyriaBody(prompt) {
  return { model: LYRIA_CLIP_MODEL, input: prompt, store: false };
}

export function studioStoragePath(uid, id, extension) {
  if (!/^[A-Za-z0-9]{8,128}$/.test(uid)) fail("invalid-argument", "Sign in again to generate a clip.");
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id))
    fail("internal", "The clip could not be stored.");
  const ext = extension === "wav" ? "wav" : "mp3";
  return `users/${uid}/studio/${id}.${ext}`;
}

/** Per signed-in user, UTC day. A new day starts the count over. */
export function nextGenerationCount(record, today, cap = DAILY_GENERATION_CAP) {
  const count = record && record.day === today ? Number(record.count) || 0 : 0;
  if (count >= cap) return { allowed: false, count, day: today };
  return { allowed: true, count: count + 1, day: today };
}

export function releasedCount(record, day) {
  if (!record || record.day !== day) return Number(record?.count) || 0;
  return Math.max(0, (Number(record.count) || 0) - 1);
}

function errorText(body, raw) {
  const message = body?.error?.message || body?.error?.status || "";
  const errors = body?.errors ? JSON.stringify(body.errors) : "";
  const snippet = typeof raw === "string" ? raw.slice(0, 500) : "";
  return `${message} ${errors} ${snippet}`;
}

export function classifyLyriaHttp(status, body, raw) {
  const text = errorText(body, raw);
  if (/block|prohibited|safety|policy|recitation/i.test(text)) return "blocked";
  if (status === 400 && /block|prohibited|safety|policy|recitation/i.test(text)) return "blocked";
  return "unavailable";
}

export function interactionFailure(body) {
  if (!body || typeof body !== "object") return "unavailable";
  const text = errorText(body, "");
  if (/block|prohibited|safety|policy|recitation/i.test(text)) return "blocked";
  if (body.status === "failed" || body.status === "cancelled" || body.status === "incomplete")
    return "unavailable";
  return null;
}

function audioBlock(block) {
  if (!block || block.type !== "audio" || typeof block.data !== "string" || !block.data) return null;
  const mime = block.mime_type || block.mimeType || "audio/mpeg";
  return { base64: block.data, mimeType: String(mime) };
}

/** Audio lives on model_output steps, as documented for the Interactions API. */
export function audioFromInteraction(body) {
  if (!body || typeof body !== "object") return null;
  const found = [];
  const collect = (step) => {
    if (!step || typeof step !== "object") return;
    const direct = audioBlock(step);
    if (direct) found.push(direct);
    const content = Array.isArray(step.content) ? step.content : [];
    for (const block of content) {
      const audio = audioBlock(block);
      if (audio) found.push(audio);
    }
  };
  const steps = Array.isArray(body.steps) ? body.steps : [];
  const outputs = Array.isArray(body.outputs) ? body.outputs : [];
  for (const step of [...steps, ...outputs]) {
    if (step?.type && step.type !== "model_output" && !Array.isArray(step.content)) continue;
    collect(step);
  }
  if (body.output_audio) collect({ type: "model_output", content: [body.output_audio] });
  return found.length ? found[found.length - 1] : null;
}

export async function requestLyriaClip(apiKey, prompt, fetchImpl = fetch) {
  let response;
  try {
    response = await fetchImpl(LYRIA_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body: JSON.stringify(buildLyriaBody(prompt)),
      signal: AbortSignal.timeout(150000),
    });
  } catch {
    return { kind: "unavailable", status: 0 };
  }
  const raw = await response.text();
  let body = null;
  try {
    body = JSON.parse(raw);
  } catch {
    body = null;
  }
  if (!response.ok) return { kind: classifyLyriaHttp(response.status, body, raw), status: response.status };
  const failure = interactionFailure(body);
  if (failure) return { kind: failure, status: response.status };
  const audio = audioFromInteraction(body);
  if (!audio) return { kind: "unavailable", status: response.status };
  const bytes = Buffer.from(audio.base64, "base64");
  if (bytes.length < 1024 || bytes.length > 8_000_000) return { kind: "unavailable", status: response.status };
  const mimeType = /wav|wave/i.test(audio.mimeType) ? "audio/wav" : "audio/mpeg";
  return { kind: "audio", bytes, mimeType, status: response.status };
}
