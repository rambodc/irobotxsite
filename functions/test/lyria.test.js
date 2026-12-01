import test from "node:test";
import assert from "node:assert/strict";
import {
  DAILY_GENERATION_CAP,
  LYRIA_SMOKE_PROMPTS,
  audioFromInteraction,
  buildLyriaBody,
  buildLyriaPrompt,
  classifyLyriaHttp,
  interactionFailure,
  nextGenerationCount,
  readClipRequest,
  releasedCount,
  requestLyriaClip,
  studioStoragePath,
} from "../studio/lyria.js";

test("clip requests keep a bounded prompt, the project tempo, and a known key", () => {
  const input = readClipRequest({
    prompt: "  dusty boom-bap drums  ",
    vocals: false,
    lyrics: "should be ignored",
    bpm: 96.4,
    key: "F minor",
    model: "lyria-3.5",
  });
  assert.equal(input.prompt, "dusty boom-bap drums");
  assert.equal(input.vocals, false);
  assert.equal(input.lyrics, "");
  assert.equal(input.bpm, 96);
  assert.equal(input.key, "F minor");
  assert.throws(() => readClipRequest({ prompt: "no", bpm: 120 }));
  assert.throws(() => readClipRequest({ prompt: "warm rhodes chords", bpm: "fast" }));
  assert.equal(readClipRequest({ prompt: "warm rhodes chords", bpm: 10, key: "not a key" }).key, null);
  assert.equal(readClipRequest({ prompt: "warm rhodes chords", bpm: 10 }).bpm, 40);
  assert.equal(readClipRequest({ prompt: "warm rhodes chords", bpm: 900 }).bpm, 300);
});

test("the deploy check has a few plain instrumental prompts", () => {
  assert.ok(LYRIA_SMOKE_PROMPTS.length >= 3);
  for (const prompt of LYRIA_SMOKE_PROMPTS) {
    assert.match(prompt, /[A-Za-z]/);
    assert.doesNotMatch(prompt, /vocal|lyric|sing/i);
  }
});

test("the Lyria prompt carries tempo, key, and the vocal choice", () => {
  const instrumental = buildLyriaPrompt({
    prompt: "dusty boom-bap drums",
    vocals: false,
    lyrics: "",
    bpm: 96,
    key: "F minor",
  });
  assert.match(instrumental, /dusty boom-bap drums/);
  assert.match(instrumental, /96 BPM/);
  assert.match(instrumental, /F minor/);
  assert.match(instrumental, /30-second clip/);
  assert.match(instrumental, /Instrumental only, no vocals/);
  const sung = buildLyriaPrompt({
    prompt: "warm rhodes",
    vocals: true,
    lyrics: "[Chorus]\nHold on",
    bpm: 120,
    key: null,
  });
  assert.match(sung, /Include vocals/);
  assert.match(sung, /\[Chorus\]\nHold on/);
  assert.doesNotMatch(sung, /in null/);
  assert.deepEqual(buildLyriaBody(instrumental), {
    model: "lyria-3-clip-preview",
    input: instrumental,
    store: false,
  });
});

test("storage paths stay inside the signed-in user's studio folder", () => {
  const id = "11111111-1111-4111-8111-111111111111";
  assert.equal(studioStoragePath("abcdefghij", id, "mp3"), `users/abcdefghij/studio/${id}.mp3`);
  assert.equal(studioStoragePath("abcdefghij", id, "wav"), `users/abcdefghij/studio/${id}.wav`);
  assert.throws(() => studioStoragePath("../etc", id, "mp3"));
  assert.throws(() => studioStoragePath("abcdefghij", "../passwd", "mp3"));
});

test("the daily cap is 50 generations per user and resets the next UTC day", () => {
  assert.equal(DAILY_GENERATION_CAP, 50);
  assert.deepEqual(nextGenerationCount(null, "2026-12-01"), { allowed: true, count: 1, day: "2026-12-01" });
  assert.deepEqual(nextGenerationCount({ day: "2026-11-30", count: 50 }, "2026-12-01"), {
    allowed: true,
    count: 1,
    day: "2026-12-01",
  });
  const full = nextGenerationCount({ day: "2026-12-01", count: 50 }, "2026-12-01");
  assert.equal(full.allowed, false);
  assert.equal(full.count, 50);
  assert.equal(releasedCount({ day: "2026-12-01", count: 3 }, "2026-12-01"), 2);
  assert.equal(releasedCount({ day: "2026-12-01", count: 0 }, "2026-12-01"), 0);
  assert.equal(releasedCount({ day: "2026-11-30", count: 4 }, "2026-12-01"), 4);
});

test("audio is read from Interactions model_output steps and safety blocks are distinct from outages", () => {
  const body = {
    status: "completed",
    model: "lyria-3-clip-preview",
    steps: [
      { type: "model_output", content: [{ type: "text", text: "[Verse]\nHello" }] },
      { type: "model_output", content: [{ type: "audio", mime_type: "audio/mpeg", data: "QQ==" }] },
    ],
  };
  assert.deepEqual(audioFromInteraction(body), { base64: "QQ==", mimeType: "audio/mpeg" });
  assert.equal(interactionFailure(body), null);
  assert.equal(
    classifyLyriaHttp(400, { error: { status: "INVALID_ARGUMENT", message: "Input blocked: prohibited_content" } }, ""),
    "blocked",
  );
  assert.equal(classifyLyriaHttp(503, { error: { message: "unavailable" } }, ""), "unavailable");
  assert.equal(classifyLyriaHttp(401, { error: { message: "API key not valid" } }, ""), "unavailable");
  assert.equal(interactionFailure({ status: "failed", errors: [{ message: "backend" }] }), "unavailable");
  assert.equal(
    interactionFailure({ status: "failed", error: { message: "prompt blocked by safety policy" } }),
    "blocked",
  );
});

test("a Lyria response becomes audio bytes and a blocked prompt does not", async () => {
  const payload = Buffer.concat([Buffer.from("ID3"), Buffer.alloc(1200, 7)]);
  const ok = await requestLyriaClip("test-key", "dusty drums", async (url, init) => {
    assert.equal(url, "https://generativelanguage.googleapis.com/v1beta/interactions");
    assert.equal(init.headers["x-goog-api-key"], "test-key");
    const sent = JSON.parse(init.body);
    assert.equal(sent.model, "lyria-3-clip-preview");
    assert.equal(sent.store, false);
    assert.match(sent.input, /dusty drums/);
    return {
      ok: true,
      status: 200,
      text: async () =>
        JSON.stringify({
          status: "completed",
          steps: [
            {
              type: "model_output",
              content: [{ type: "audio", mime_type: "audio/mpeg", data: payload.toString("base64") }],
            },
          ],
        }),
    };
  });
  assert.equal(ok.kind, "audio");
  assert.equal(ok.mimeType, "audio/mpeg");
  assert.equal(ok.bytes.toString(), payload.toString());
  const blocked = await requestLyriaClip("test-key", "bad", async () => ({
    ok: false,
    status: 400,
    text: async () => JSON.stringify({ error: { message: "The prompt was blocked by safety filters." } }),
  }));
  assert.equal(blocked.kind, "blocked");
  const down = await requestLyriaClip("test-key", "bad", async () => {
    throw new Error("network");
  });
  assert.equal(down.kind, "unavailable");
});
