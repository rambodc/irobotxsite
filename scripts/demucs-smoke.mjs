/** Split one real Lyria clip through the deployed Demucs service. Prints timings and stem sizes only. */
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LYRIA_SMOKE_PROMPTS, buildLyriaPrompt, requestLyriaClip } from "../functions/studio/lyria.js";
import { STEM_NAMES } from "../functions/studio/stems.js";

const key = process.env.GEMINI_API_KEY;
const origin = process.env.STUDIO_DEMUCS_URL;
if (!key) {
  console.error("GEMINI_API_KEY is not set");
  process.exit(1);
}
if (!origin || !origin.startsWith("https://")) {
  console.error("STUDIO_DEMUCS_URL is not set");
  process.exit(1);
}

const token = spawnSync("gcloud", ["auth", "print-identity-token", `--audiences=${origin}`], { encoding: "utf8" });
if (token.status !== 0 || !token.stdout.trim()) {
  console.error("Could not mint an identity token for the Demucs service");
  process.exit(1);
}
const bearer = token.stdout.trim();

let clip = null;
for (const text of LYRIA_SMOKE_PROMPTS) {
  const prompt = buildLyriaPrompt({ prompt: text, vocals: false, lyrics: "", bpm: 100, key: null });
  clip = await requestLyriaClip(key, prompt);
  if (clip.kind === "audio") break;
  console.error(`Lyria split source returned ${clip.kind} (HTTP ${clip.status || 0})`);
}
if (!clip || clip.kind !== "audio") {
  console.error("Lyria did not return audio for the split check");
  process.exit(1);
}

async function once(label) {
  const started = Date.now();
  const split = await fetch(`${origin}/split`, {
    method: "POST",
    headers: { Authorization: `Bearer ${bearer}`, "Content-Type": "application/octet-stream" },
    body: clip.bytes,
  });
  if (!split.ok) {
    console.error(`${label} split failed (HTTP ${split.status})`);
    process.exit(1);
  }
  const job = await split.json();
  const dir = mkdtempSync(join(tmpdir(), "stems-"));
  const stems = [];
  try {
    for (const name of STEM_NAMES) {
      const response = await fetch(`${origin}/jobs/${job.jobId}/${name}`, {
        headers: { Authorization: `Bearer ${bearer}` },
      });
      if (!response.ok) {
        console.error(`${label} stem ${name} failed (HTTP ${response.status})`);
        process.exit(1);
      }
      const bytes = Buffer.from(await response.arrayBuffer());
      const file = join(dir, `${name}.wav`);
      writeFileSync(file, bytes);
      const probe = spawnSync(
        "ffprobe",
        ["-v", "error", "-show_entries", "format=duration:stream=codec_name", "-of", "json", file],
        { encoding: "utf8" },
      );
      if (probe.status !== 0) {
        console.error(`${label} stem ${name} is not a readable wav`);
        process.exit(1);
      }
      const parsed = JSON.parse(probe.stdout);
      const duration = Number(parsed.format?.duration);
      if (!(duration >= 20 && duration <= 40)) {
        console.error(`${label} stem ${name} duration ${duration || 0} is outside 20–40s`);
        process.exit(1);
      }
      stems.push({ name, bytes: bytes.length, duration, codec: parsed.streams?.[0]?.codec_name || "unknown" });
    }
  } finally {
    await fetch(`${origin}/jobs/${job.jobId}`, { method: "DELETE", headers: { Authorization: `Bearer ${bearer}` } });
    rmSync(dir, { recursive: true, force: true });
  }
  const seconds = (Date.now() - started) / 1000;
  console.log(`${label}_seconds ${seconds.toFixed(1)}`);
  for (const stem of stems) {
    console.log(`${label} ${stem.name} ${stem.codec} ${stem.duration.toFixed(2)}s ${stem.bytes} bytes`);
  }
  return seconds;
}

await once("cold");
await once("warm");
