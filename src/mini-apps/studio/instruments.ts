import { pickSample, sampleFallback, type SampleBank } from "./sampleBank";
import { soundingDuration, type InstrumentId, type MidiControl, type MidiNote, type Track } from "./model";

export interface SynthParams {
  cutoff: number;
  resonance: number;
  attack: number;
  release: number;
  tone: number;
  drive: number;
}

export function paramsOf(track: Pick<Track, "cutoff" | "resonance" | "attack" | "release" | "tone" | "drive">): SynthParams {
  return {
    cutoff: track.cutoff,
    resonance: track.resonance,
    attack: track.attack,
    release: track.release,
    tone: track.tone,
    drive: track.drive,
  };
}

export type DrumPiece = "kick" | "snare" | "hat" | "openhat" | "tom" | "clap" | "cymbal";

const DRUMS: Record<number, DrumPiece> = {
  35: "kick",
  36: "kick",
  37: "snare",
  38: "snare",
  40: "snare",
  39: "clap",
  41: "tom",
  43: "tom",
  45: "tom",
  47: "tom",
  48: "tom",
  42: "hat",
  44: "hat",
  46: "openhat",
  49: "cymbal",
  51: "cymbal",
};

/** General MIDI drum notes, which is what an MPK Mini's pads send by default. */
export function drumPiece(pitch: number): DrumPiece {
  return DRUMS[pitch] ?? (["kick", "snare", "hat", "tom", "clap", "openhat", "cymbal", "tom"] as DrumPiece[])[((pitch % 8) + 8) % 8];
}

export function driveCurve(amount: number): Float32Array<ArrayBuffer> {
  const size = 256;
  const curve = new Float32Array(new ArrayBuffer(size * 4));
  const drive = 1 + Math.min(1, Math.max(0, amount)) * 8;
  const norm = Math.tanh(drive);
  for (let index = 0; index < size; index++) {
    const x = (index / (size - 1)) * 2 - 1;
    curve[index] = Math.tanh(x * drive) / norm;
  }
  return curve;
}

export function cutoffHz(amount: number): number {
  const t = Math.min(1, Math.max(0, amount));
  return 180 * Math.pow(14000 / 180, t);
}

const noiseCache = new WeakMap<BaseAudioContext, AudioBuffer>();

function noise(ctx: BaseAudioContext): AudioBuffer {
  const cached = noiseCache.get(ctx);
  if (cached) return cached;
  const length = Math.floor(ctx.sampleRate * 0.8);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let index = 0; index < length; index++) data[index] = Math.random() * 2 - 1;
  noiseCache.set(ctx, buffer);
  return buffer;
}

export interface Voice {
  release: (when: number) => void;
  stop: () => void;
  /** Semitones, used by the MPK joystick's pitch-bend axis. */
  bend: (semitones: number, when?: number) => void;
  /** 0–1 depth, used by the joystick's mod-wheel axis. */
  vibrato: (amount: number, when?: number) => void;
}

/** Bank A is 36–43 and bank B is 44–51. Both land on the same eight pad slots. */
export function padSlot(pitch: number): number | null {
  if (pitch < 36 || pitch > 51) return null;
  return (pitch - 36) % 8;
}

/** Soft pad hits stay audible. Full velocity is hot; the master limiter holds the peak. */
export function velocityGain(velocity: number): number {
  const value = Math.min(1, Math.max(0, velocity));
  return Math.min(1.15, 0.42 + 0.78 * Math.pow(value, 0.4));
}

/** Start a voice. When `heldFor` is set, the release is scheduled up front (export and clip playback). */
export function startVoice(
  ctx: BaseAudioContext,
  destination: AudioNode,
  instrument: InstrumentId,
  pitch: number,
  velocity: number,
  when: number,
  params: SynthParams,
  heldFor?: number,
  sample?: AudioBuffer | null,
  bank?: SampleBank | null,
): Voice {
  const output = ctx.createGain();
  output.connect(destination);
  const level = velocityGain(velocity);
  const attack = 0.004 + params.attack * 0.45;
  const release = 0.04 + params.release * 1.1;
  const begun = Math.max(when, ctx.currentTime);
  output.gain.setValueAtTime(0.0001, begun);
  output.gain.exponentialRampToValueAtTime(level, begun + attack);
  const oscillators: OscillatorNode[] = [];
  const sources: AudioBufferSourceNode[] = [];
  const stopAt = (time: number) => {
    for (const osc of oscillators) {
      try {
        osc.stop(time);
      } catch {
        /* already stopped */
      }
    }
    for (const source of sources) {
      try {
        source.stop(time);
      } catch {
        /* already stopped */
      }
    }
  };
  const releaseAt = (time: number) => {
    const at = Math.max(time, begun + attack);
    output.gain.cancelScheduledValues(at);
    output.gain.setValueAtTime(Math.max(0.0001, level), at);
    output.gain.exponentialRampToValueAtTime(0.0001, at + release);
    stopAt(at + release + 0.05);
  };
  if (heldFor != null) {
    const at = Math.max(begun + heldFor, begun + attack);
    output.gain.setValueAtTime(Math.max(0.0001, level), at);
    output.gain.exponentialRampToValueAtTime(0.0001, at + release);
  }
  const pitched: Pitched[] = [];
  const played = playSample(ctx, output, instrument, pitch, velocity, begun, sources, pitched, bank);
  if (played) {
    /* sampled voice */
  } else if (instrument === "drums" || instrument === "kit-room") {
    voiceDrum(ctx, output, drumPiece(pitch), begun, sources, oscillators);
  } else if (instrument === "sampler" && sample) {
    const source = ctx.createBufferSource();
    source.buffer = sample;
    const root = padSlot(pitch) != null ? 1 : Math.pow(2, (pitch - 60) / 12);
    source.playbackRate.setValueAtTime(root, begun);
    source.connect(output);
    source.start(begun);
    sources.push(source);
    pitched.push({ kind: "rate", node: source.playbackRate, base: root });
  } else {
    const fallback = sampleFallback(instrument) ?? (instrument === "sampler" ? "keys" : instrument);
    const tonal = fallback === "drums" ? "keys" : fallback;
    pitched.push(...voiceTonal(ctx, output, tonal, pitch, begun, params, oscillators));
  }
  if (heldFor != null) stopAt(begun + Math.max(attack, heldFor) + release + 0.05);
  const applyBend = (semitones: number, when = ctx.currentTime) => {
    const ratio = Math.pow(2, Math.max(-2, Math.min(2, semitones)) / 12);
    const at = Math.max(when, begun);
    for (const item of pitched) {
      const next = Math.max(item.kind === "rate" ? 0.05 : 20, item.base * ratio);
      item.node.setTargetAtTime(next, at, 0.012);
    }
  };
  return {
    release: releaseAt,
    stop: () => stopAt(ctx.currentTime),
    bend: applyBend,
    vibrato: (amount, when = ctx.currentTime) => {
      const depth = Math.max(0, Math.min(1, amount)) * 14;
      const at = Math.max(when, begun);
      for (const item of pitched) item.vibrato?.setTargetAtTime(depth, at, 0.03);
    },
  };
}

interface Pitched {
  kind: "freq" | "rate";
  node: AudioParam;
  base: number;
  vibrato?: AudioParam;
}

function playSample(
  ctx: BaseAudioContext,
  output: GainNode,
  instrument: InstrumentId,
  pitch: number,
  velocity: number,
  when: number,
  sources: AudioBufferSourceNode[],
  pitched: Pitched[],
  bank?: SampleBank | null,
): boolean {
  if (!bank || bank.id !== instrument) return false;
  const piece = bank.kind === "drum" ? drumPiece(pitch) : undefined;
  const chosen = pickSample(bank, pitch, velocity, piece);
  if (!chosen) return false;
  const source = ctx.createBufferSource();
  source.buffer = chosen.buffer;
  source.playbackRate.setValueAtTime(chosen.rate, when);
  source.connect(output);
  source.start(when);
  sources.push(source);
  pitched.push({ kind: "rate", node: source.playbackRate, base: chosen.rate });
  return true;
}

function voiceTonal(
  ctx: BaseAudioContext,
  output: GainNode,
  instrument: Exclude<InstrumentId, "drums" | "sampler">,
  pitch: number,
  when: number,
  params: SynthParams,
  oscillators: OscillatorNode[],
): Pitched[] {
  const frequency = 440 * Math.pow(2, (pitch - 69) / 12);
  const tone = params.tone;
  const pitched: Pitched[] = [];
  const make = (type: OscillatorType, freq: number, gain: number) => {
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();
    const lfo = ctx.createOscillator();
    const depth = ctx.createGain();
    const base = Math.max(20, freq);
    osc.type = type;
    osc.frequency.setValueAtTime(base, when);
    depth.gain.value = 0;
    lfo.frequency.value = 5.5;
    lfo.connect(depth);
    depth.connect(osc.frequency);
    amp.gain.value = gain;
    osc.connect(amp);
    amp.connect(output);
    osc.start(when);
    lfo.start(when);
    oscillators.push(osc, lfo);
    pitched.push({ kind: "freq", node: osc.frequency, base, vibrato: depth.gain });
  };
  if (instrument === "keys") {
    make("sine", frequency, 0.85);
    make("triangle", frequency * 2.003, 0.22 * (0.4 + tone));
    make("sine", frequency * 3, 0.08 * tone);
  } else if (instrument === "bass") {
    make("sawtooth", frequency, 0.55);
    make("square", frequency * 0.5, 0.35);
  } else if (instrument === "pad") {
    make("sawtooth", frequency * (1 - 0.008 * tone), 0.28);
    make("sawtooth", frequency * (1 + 0.01 * tone), 0.28);
    make("triangle", frequency * 2, 0.12);
  } else {
    make("square", frequency, 0.32 + tone * 0.2);
    make("sawtooth", frequency * 1.005, 0.28);
  }
  return pitched;
}

function voiceDrum(
  ctx: BaseAudioContext,
  output: GainNode,
  piece: DrumPiece,
  when: number,
  sources: AudioBufferSourceNode[],
  oscillators: OscillatorNode[],
) {
  const osc = ctx.createOscillator();
  const amp = ctx.createGain();
  osc.connect(amp);
  amp.connect(output);
  oscillators.push(osc);
  if (piece === "kick") {
    osc.type = "sine";
    osc.frequency.setValueAtTime(160, when);
    osc.frequency.exponentialRampToValueAtTime(46, when + 0.14);
    amp.gain.setValueAtTime(1, when);
    amp.gain.exponentialRampToValueAtTime(0.0001, when + 0.32);
  } else if (piece === "tom") {
    osc.type = "sine";
    osc.frequency.setValueAtTime(180, when);
    osc.frequency.exponentialRampToValueAtTime(80, when + 0.18);
    amp.gain.setValueAtTime(0.8, when);
    amp.gain.exponentialRampToValueAtTime(0.0001, when + 0.28);
  } else {
    osc.type = "triangle";
    osc.frequency.setValueAtTime(piece === "snare" ? 190 : 240, when);
    const body = piece === "snare" ? 0.75 : piece === "clap" ? 0.7 : 0.55;
    amp.gain.setValueAtTime(body, when);
    amp.gain.exponentialRampToValueAtTime(0.0001, when + 0.12);
  }
  osc.start(when);
  osc.stop(when + 0.4);
  if (piece !== "kick" && piece !== "tom") {
    const source = ctx.createBufferSource();
    const filter = ctx.createBiquadFilter();
    source.buffer = noise(ctx);
    filter.type = piece === "hat" || piece === "openhat" || piece === "cymbal" ? "highpass" : "bandpass";
    filter.frequency.value = piece === "cymbal" ? 5000 : piece === "hat" || piece === "openhat" ? 7000 : 1800;
    const louder = ctx.createGain();
    louder.gain.value = piece === "hat" ? 0.62 : piece === "snare" ? 0.9 : piece === "clap" ? 0.82 : 0.7;
    source.connect(filter);
    filter.connect(louder);
    louder.connect(output);
    source.start(when);
    sources.push(source);
    const length = piece === "openhat" || piece === "cymbal" ? 0.35 : piece === "hat" ? 0.05 : 0.18;
    try {
      source.stop(when + length);
    } catch {
      /* already stopped */
    }
  }
}

export function scheduleMidiNotes(
  ctx: BaseAudioContext,
  destination: AudioNode,
  instrument: InstrumentId,
  notes: MidiNote[],
  clipStart: number,
  params: SynthParams,
  from: number,
  until: number,
  when: number,
  sampleFor: (pitch: number) => AudioBuffer | null,
  controls: MidiControl[] = [],
  bank?: SampleBank | null,
) {
  const now = ctx.currentTime;
  for (const note of notes) {
    const heldFor = soundingDuration(note, controls);
    const start = clipStart + note.start;
    const end = start + heldFor;
    if (end <= from + 0.001 || start >= until) continue;
    const skip = Math.max(0, from - start);
    const playStart = start + skip;
    let at = when + (playStart - from);
    let held = Math.max(0.03, end - playStart);
    if (at < now) {
      held -= now - at;
      at = now;
    }
    if (held <= 0.01) continue;
    const voice = startVoice(ctx, destination, instrument, note.pitch, note.velocity, at, params, held, sampleFor(note.pitch), bank);
    for (const event of controls) {
      const abs = clipStart + event.time;
      if (abs < start - 0.0001 || abs > end + 0.0001) continue;
      const eventAt = when + (abs - from);
      if (event.kind === "bend" && instrument !== "drums") voice.bend(event.value * 2, eventAt);
      if (event.kind === "mod" && instrument !== "drums") voice.vibrato(event.value, eventAt);
    }
  }
}
