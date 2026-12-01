import type { InstrumentId } from "./model";
import { SAMPLE_FILES } from "./sampleCatalog";

export interface SampleCredit {
  id: string;
  label: string;
  source: string;
  license: string;
  credit: string;
}

export const LYRIA_CREDIT = {
  label: "Generated clips",
  credit: "Generated with Google Lyria. Clips include Google's SynthID watermark.",
};

export const SAMPLE_CREDITS: SampleCredit[] = [
  {
    id: "piano",
    label: "Grand piano",
    source: "Salamander Grand Piano",
    license: "CC BY 3.0",
    credit: "Alexander Holm. Yamaha C5, two velocity layers, every minor third.",
  },
  {
    id: "rhodes",
    label: "Electric piano",
    source: "jRhodes3d",
    license: "CC BY 4.0",
    credit: "Jeffrey Learman. 1977 Rhodes Mark I Stage 73.",
  },
  {
    id: "guitar",
    label: "Electric guitar",
    source: "Emily Guitar",
    license: "CC0",
    credit: "Karoryfer Samples, played by D. Smolken. Epiphone Emily the Strange.",
  },
  {
    id: "strings",
    label: "String ensemble",
    source: "VSCO 2 Community Edition",
    license: "CC0",
    credit: "Versilian Studios, Sam Gossner and Simon Dalzell. Violin section.",
  },
  {
    id: "brass",
    label: "Trumpet",
    source: "VSCO 2 Community Edition",
    license: "CC0",
    credit: "Versilian Studios. Trumpet sustain.",
  },
  {
    id: "organ",
    label: "Organ",
    source: "VSCO 2 Community Edition",
    license: "CC0",
    credit: "Versilian Studios. Organ, loud registration.",
  },
  {
    id: "mallets",
    label: "Marimba",
    source: "VSCO 2 Community Edition",
    license: "CC0",
    credit: "Versilian Studios.",
  },
  {
    id: "bells",
    label: "Tubular bells",
    source: "VSCO 2 Community Edition",
    license: "CC0",
    credit: "Versilian Studios.",
  },
  {
    id: "kit-room",
    label: "Room kit",
    source: "Virtuosity Drums",
    license: "CC0",
    credit: "Versilian Studios and Karoryfer. Austin McMahon at Virtuosity Musical Instruments, Boston. Lofi mix.",
  },
];

export interface SampleZone {
  pitch: number;
  velocity: number;
  buffer: AudioBuffer;
  piece?: string;
}

export interface SampleBank {
  id: string;
  kind: "tonal" | "drum";
  zones: SampleZone[];
}

const kindOf = (id: string): "tonal" | "drum" => (id === "kit-room" ? "drum" : "tonal");

const loading = new Map<string, Promise<SampleBank>>();

export function isSampledInstrument(id: string | null | undefined): boolean {
  return Boolean(id && SAMPLE_FILES[id]);
}

export function loadSampleBank(
  ctx: BaseAudioContext,
  id: string,
  onProgress?: (amount: number) => void,
): Promise<SampleBank> {
  const existing = loading.get(id);
  if (existing) return existing;
  const files = SAMPLE_FILES[id];
  if (!files) return Promise.reject(new Error(`Unknown instrument ${id}`));
  const job = (async () => {
    const zones: SampleZone[] = [];
    for (let index = 0; index < files.length; index++) {
      const file = files[index];
      const response = await fetch(`/studio/instruments/${id}/${file.file}`);
      if (!response.ok) throw new Error(`Missing sample ${file.file}`);
      const audio = await response.arrayBuffer();
      const buffer = await ctx.decodeAudioData(audio.slice(0));
      zones.push({ pitch: file.pitch, velocity: file.velocity, buffer, piece: file.piece });
      onProgress?.((index + 1) / files.length);
    }
    return { id, kind: kindOf(id), zones };
  })();
  loading.set(id, job);
  job.catch(() => loading.delete(id));
  return job;
}

export function pickSample(bank: SampleBank, pitch: number, velocity: number, piece?: string): { buffer: AudioBuffer; rate: number } | null {
  const zones = bank.kind === "drum" ? bank.zones.filter((zone) => zone.piece === piece) : bank.zones;
  if (!zones.length) return null;
  const root = bank.kind === "drum"
    ? zones[0].pitch
    : zones.reduce((best, zone) => (Math.abs(zone.pitch - pitch) < Math.abs(best - pitch) ? zone.pitch : best), zones[0].pitch);
  const layers = zones.filter((zone) => zone.pitch === root).sort((a, b) => a.velocity - b.velocity);
  const layer = layers.find((zone) => velocity <= zone.velocity + 0.001) ?? layers[layers.length - 1];
  if (!layer) return null;
  const rate = bank.kind === "drum" ? 1 : Math.pow(2, (pitch - root) / 12);
  return { buffer: layer.buffer, rate };
}

export function sampleFallback(id: InstrumentId): "keys" | "bass" | "pad" | "lead" | "drums" | null {
  if (id === "kit-room") return "drums";
  if (id === "brass") return "lead";
  if (id === "strings") return "pad";
  if (isSampledInstrument(id)) return "keys";
  return null;
}
