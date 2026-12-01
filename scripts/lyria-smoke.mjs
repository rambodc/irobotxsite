/** One live Lyria clip call. Prints duration and codec only. Never prints the API key or audio. */
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildLyriaPrompt, requestLyriaClip } from "../functions/studio/lyria.js";

const key = process.env.GEMINI_API_KEY;
if (!key) {
  console.error("GEMINI_API_KEY is not set");
  process.exit(1);
}

const prompt = buildLyriaPrompt({
  prompt: "A short original drum machine loop with a soft shaker and a round synth bass.",
  vocals: false,
  lyrics: "",
  bpm: 100,
  key: null,
});

const outcome = await requestLyriaClip(key, prompt);
if (outcome.kind === "blocked") {
  console.error("Lyria blocked the smoke prompt");
  process.exit(1);
}
if (outcome.kind !== "audio") {
  console.error(`Lyria did not return audio (status ${outcome.status || 0})`);
  process.exit(1);
}

const header = outcome.bytes.subarray(0, 3).toString("latin1");
const sync = outcome.bytes[0] === 0xff && (outcome.bytes[1] & 0xe0) === 0xe0;
if (header !== "ID3" && !sync) {
  console.error(`Unexpected audio header (${outcome.bytes.length} bytes, ${outcome.mimeType})`);
  process.exit(1);
}

const dir = mkdtempSync(join(tmpdir(), "lyria-"));
const file = join(dir, outcome.mimeType === "audio/wav" ? "clip.wav" : "clip.mp3");
try {
  writeFileSync(file, outcome.bytes);
  const probe = spawnSync(
    "ffprobe",
    ["-v", "error", "-show_entries", "format=duration:stream=codec_type,codec_name", "-of", "json", file],
    { encoding: "utf8" },
  );
  if (probe.status !== 0) {
    console.error("ffprobe could not read the clip");
    process.exit(1);
  }
  const parsed = JSON.parse(probe.stdout);
  const duration = Number(parsed.format?.duration);
  const audio = (parsed.streams || []).find((stream) => stream.codec_type === "audio");
  if (!audio || !(duration >= 20 && duration <= 40)) {
    console.error(`Clip is not a playable ~30s track (duration ${duration || 0})`);
    process.exit(1);
  }
  console.log(`Lyria clip ok: ${duration.toFixed(1)}s ${audio.codec_name} ${outcome.bytes.length} bytes`);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
