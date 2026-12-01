import { barLength } from "./model";

export interface LoopedChannels {
  channels: Float32Array[];
  sampleRate: number;
  bars: number;
  duration: number;
}

const CROSSFADE_SECONDS = 0.015;
const ZERO_WINDOW_SECONDS = 0.008;

function mixAt(channels: Float32Array[], index: number): number {
  let sum = 0;
  for (const channel of channels) sum += channel[index] ?? 0;
  return sum / Math.max(1, channels.length);
}

function nearZero(channels: Float32Array[], index: number): boolean {
  return Math.abs(mixAt(channels, index)) < 0.015;
}

/** Latest zero crossing at or before `index`, within `window` samples. */
function zeroCrossing(channels: Float32Array[], index: number, window: number): number {
  const start = Math.max(1, index - window);
  let previous = mixAt(channels, index);
  for (let cursor = index; cursor > start; cursor--) {
    const sample = mixAt(channels, cursor - 1);
    if (previous === 0 || sample === 0 || sample * previous < 0) return cursor;
    previous = sample;
  }
  return index;
}

function take(source: Float32Array, length: number): Float32Array {
  const out = new Float32Array(length);
  out.set(source.subarray(0, length));
  return out;
}

function crossfadeStart(channels: Float32Array[], loopLength: number, fade: number): Float32Array[] {
  return channels.map((source) => {
    const out = take(source, loopLength);
    for (let index = 0; index < fade; index++) {
      const amount = fade === 1 ? 1 : index / (fade - 1);
      const fromTail = Math.cos((amount * Math.PI) / 2);
      const fromLoop = Math.sin((amount * Math.PI) / 2);
      out[index] = source[loopLength + index] * fromTail + source[index] * fromLoop;
    }
    return out;
  });
}

function crossfadeEnd(channels: Float32Array[], loopLength: number, fade: number): Float32Array[] {
  return channels.map((source) => {
    const out = take(source, loopLength);
    for (let index = 0; index < fade; index++) {
      const amount = fade === 1 ? 1 : index / (fade - 1);
      const keep = Math.cos((amount * Math.PI) / 2);
      const into = Math.sin((amount * Math.PI) / 2);
      const at = loopLength - fade + index;
      const head = (index - fade + 1 + loopLength) % loopLength;
      out[at] = source[at] * keep + source[head] * into;
    }
    return out;
  });
}

/** Trim to a whole number of bars and join the loop point with a short crossfade or a zero crossing. */
export function loopToBars(channels: Float32Array[], sampleRate: number, bpm: number): LoopedChannels {
  const frames = channels[0]?.length ?? 0;
  if (!frames || sampleRate <= 0) return { channels, sampleRate, bars: 0, duration: 0 };
  const barSamples = Math.max(1, Math.round(barLength(bpm) * sampleRate));
  const bars = Math.floor(frames / barSamples);
  if (bars < 1) return { channels: channels.map((channel) => take(channel, channel.length)), sampleRate, bars: 0, duration: frames / sampleRate };
  let loopLength = bars * barSamples;
  const window = Math.min(Math.round(ZERO_WINDOW_SECONDS * sampleRate), Math.floor(loopLength / 8));
  if (frames > loopLength) {
    const crossed = zeroCrossing(channels, loopLength, window);
    if (crossed < loopLength && crossed > loopLength - window && nearZero(channels, crossed) && nearZero(channels, 0)) {
      loopLength = crossed;
    }
  }
  const fade = Math.min(Math.round(CROSSFADE_SECONDS * sampleRate), Math.floor(loopLength / 8));
  const tail = frames - loopLength;
  const quiet = nearZero(channels, 0) && nearZero(channels, Math.max(0, loopLength - 1));
  let looped = channels.map((channel) => take(channel, loopLength));
  if (!quiet && fade >= 2 && tail >= fade) looped = crossfadeStart(channels, loopLength, fade);
  else if (!quiet && fade >= 2) looped = crossfadeEnd(channels, loopLength, fade);
  return { channels: looped, sampleRate, bars, duration: loopLength / sampleRate };
}

export function channelsOf(buffer: AudioBuffer): Float32Array[] {
  return Array.from({ length: buffer.numberOfChannels }, (_, index) => take(buffer.getChannelData(index), buffer.length));
}

export function bufferFromChannels(ctx: BaseAudioContext, channels: Float32Array[], sampleRate: number): AudioBuffer {
  const length = Math.max(1, channels[0]?.length ?? 1);
  const count = Math.max(1, channels.length);
  const buffer = ctx.createBuffer(count, length, sampleRate);
  for (let index = 0; index < count; index++) {
    buffer.getChannelData(index).set(channels[index] ?? new Float32Array(length));
  }
  return buffer;
}
