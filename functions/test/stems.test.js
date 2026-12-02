import test from "node:test";
import assert from "node:assert/strict";
import { nextGenerationCount } from "../studio/lyria.js";
import {
  DAILY_SPLIT_CAP,
  SPLIT_CAP_MESSAGE,
  isLyriaObject,
  stemStoragePath,
  wavDuration,
} from "../studio/stems.js";
import { splitWithDemucs } from "../studio/demucs.js";
import { createSplitStudioClip } from "../studio/split.js";

const UID = "abcdefghij";
const CLIP = "11111111-1111-4111-8111-111111111111";
const STEMS = ["drums", "bass", "vocals", "guitar", "piano", "other"];

function wav(seconds = 1) {
  const rate = 44100;
  const channels = 2;
  const data = Buffer.alloc(rate * seconds * channels * 2);
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + data.length, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate * channels * 2, 28);
  header.writeUInt16LE(channels * 2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
}

function memoryDb(start) {
  let record = start;
  return {
    doc() {
      return {};
    },
    async runTransaction(run) {
      await run({
        async get() {
          return { exists: record != null, data: () => record };
        },
        set(_ref, data) {
          record = { ...(record || {}), ...data };
        },
      });
    },
    read: () => record,
  };
}

function bucketFrom(files) {
  return {
    file(path) {
      return {
        async exists() {
          return [files.has(path)];
        },
        async getMetadata() {
          return [files.get(path).metadata];
        },
        async download() {
          return [files.get(path).bytes];
        },
        async save(bytes, options) {
          files.set(path, { bytes, metadata: options.metadata });
        },
      };
    },
  };
}

class HttpsError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

function handlerFor({ files, record, runSplit }) {
  const database = memoryDb(record);
  const bucket = bucketFrom(files);
  const handler = createSplitStudioClip({
    onCall: (_options, fn) => fn,
    HttpsError,
    current: async () => ({ uid: UID }),
    db: database,
    options: {},
    FieldValue: { serverTimestamp: () => "now" },
    bucketFor: () => bucket,
    runSplit,
  });
  return { handler, database, files };
}

test("stem paths stay under the owning clip and the cap is 20", () => {
  assert.equal(
    stemStoragePath(UID, CLIP, "drums"),
    `users/${UID}/studio/stems/${CLIP}/drums.wav`,
  );
  assert.throws(() => stemStoragePath(UID, CLIP, "violin"));
  assert.equal(DAILY_SPLIT_CAP, 20);
  assert.equal(nextGenerationCount({ day: "2026-12-02", count: 20 }, "2026-12-02", DAILY_SPLIT_CAP).allowed, false);
  assert.equal(nextGenerationCount({ day: "2026-12-01", count: 20 }, "2026-12-02", DAILY_SPLIT_CAP).count, 1);
  assert.equal(isLyriaObject({ metadata: { model: "lyria-3-clip-preview", owner: UID } }, UID), true);
  assert.equal(isLyriaObject({ metadata: { model: "upload", owner: UID } }, UID), false);
  assert.equal(isLyriaObject({ metadata: { model: "lyria-3-clip-preview", owner: "someoneelse" } }, UID), false);
  const duration = wavDuration(wav(2));
  assert.ok(Math.abs(duration - 2) < 0.001);
  assert.equal(wavDuration(Buffer.from("not-audio")), null);
});

test("the Demucs client keeps each stem and drops the job", async () => {
  const calls = [];
  const audio = wav(1);
  const job = "22222222-2222-4222-8222-222222222222";
  const outcome = await splitWithDemucs({
    origin: "https://studio-demucs.example.run.app",
    audio: Buffer.from("mp3"),
    token: "token",
    fetchImpl: async (url, init) => {
      calls.push({ url, method: init.method || "GET" });
      if (String(url).endsWith("/split")) {
        assert.equal(init.headers.Authorization, "Bearer token");
        return { ok: true, status: 200, json: async () => ({ jobId: job, stems: STEMS }) };
      }
      if (init.method === "DELETE") return { ok: true, status: 204, json: async () => ({}) };
      return { ok: true, status: 200, arrayBuffer: async () => audio.buffer.slice(audio.byteOffset, audio.byteOffset + audio.byteLength) };
    },
  });
  assert.equal(outcome.kind, "stems");
  assert.deepEqual(outcome.stems.map((stem) => stem.name), STEMS);
  assert.equal(calls.at(-1).method, "DELETE");
  const blocked = await splitWithDemucs({
    origin: "http://insecure.example",
    audio: Buffer.from("mp3"),
    token: "token",
    fetchImpl: async () => {
      throw new Error("should not be called");
    },
  });
  assert.equal(blocked.kind, "unconfigured");
});

test("a split stores six stems for a Lyria clip and refunds a service failure", async () => {
  const source = `users/${UID}/studio/${CLIP}.mp3`;
  const files = new Map([
    [source, { bytes: Buffer.from("mp3-bytes"), metadata: { metadata: { model: "lyria-3-clip-preview", owner: UID } } }],
  ]);
  const stems = STEMS.map((name) => ({ name, bytes: wav(1), duration: 1 }));
  const ok = handlerFor({ files, record: null, runSplit: async () => ({ kind: "stems", stems }) });
  const saved = await ok.handler({ data: { clipId: CLIP } });
  assert.equal(saved.stems.length, 6);
  assert.equal(saved.stems[0].storagePath, `users/${UID}/studio/stems/${CLIP}/drums.wav`);
  assert.equal(ok.files.get(saved.stems[0].storagePath).metadata.metadata.model, "htdemucs_6s");
  assert.equal(ok.database.read().count, 1);

  const denied = handlerFor({
    files: new Map([[source, { bytes: Buffer.from("mp3"), metadata: { metadata: { model: "upload", owner: UID } } }]]),
    record: null,
    runSplit: async () => {
      throw new Error("should not split an upload");
    },
  });
  await assert.rejects(denied.handler({ data: { clipId: CLIP } }), (error) => error.code === "permission-denied");
  assert.equal(denied.database.read(), null);

  const failed = handlerFor({
    files,
    record: { day: new Date().toISOString().slice(0, 10), count: 3 },
    runSplit: async () => ({ kind: "timeout", status: 0 }),
  });
  await assert.rejects(failed.handler({ data: { clipId: CLIP } }), (error) => error.code === "deadline-exceeded");
  assert.equal(failed.database.read().count, 3);

  const capped = handlerFor({
    files,
    record: { day: new Date().toISOString().slice(0, 10), count: 20 },
    runSplit: async () => ({ kind: "stems", stems }),
  });
  await assert.rejects(capped.handler({ data: { clipId: CLIP } }), (error) => {
    assert.equal(error.code, "resource-exhausted");
    assert.match(error.message, new RegExp(SPLIT_CAP_MESSAGE.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
    return true;
  });
  assert.equal(capped.database.read().count, 20);
});
