import { newId } from "./model";
import { computePeaks, type Peaks } from "./waveform";

export interface Asset {
  id: string;
  name: string;
  type: string;
  duration: number;
  sampleRate: number;
  channels: number;
  buffer: AudioBuffer;
  peaks: Peaks;
  data: ArrayBuffer;
}

export const AUDIO_NAME = /\.(mp3|wav|wave|m4a|aac|ogg|oga|flac|aiff|aif|webm|mp4)$/i;

export function isAudioFile(file: File): boolean {
  return file.type.startsWith("audio/") || AUDIO_NAME.test(file.name);
}

function assetName(filename: string): string {
  return filename.replace(/\.[^/.]+$/, "") || filename;
}

export async function decodeFile(file: File, ctx: BaseAudioContext): Promise<Asset> {
  const data = await file.arrayBuffer();
  const buffer = await ctx.decodeAudioData(data.slice(0));
  return {
    id: newId(),
    name: assetName(file.name),
    type: file.type || "audio/wav",
    duration: buffer.duration,
    sampleRate: buffer.sampleRate,
    channels: buffer.numberOfChannels,
    buffer,
    peaks: computePeaks(buffer),
    data,
  };
}

export function assetFromBuffer(
  id: string,
  name: string,
  type: string,
  buffer: AudioBuffer,
  data: ArrayBuffer,
): Asset {
  return {
    id,
    name,
    type,
    duration: buffer.duration,
    sampleRate: buffer.sampleRate,
    channels: buffer.numberOfChannels,
    buffer,
    peaks: computePeaks(buffer),
    data,
  };
}

export async function decodeStored(
  file: { id: string; name: string; type: string; data: ArrayBuffer },
  ctx: BaseAudioContext,
): Promise<Asset> {
  const buffer = await ctx.decodeAudioData(file.data.slice(0));
  return {
    id: file.id,
    name: file.name,
    type: file.type,
    duration: buffer.duration,
    sampleRate: buffer.sampleRate,
    channels: buffer.numberOfChannels,
    buffer,
    peaks: computePeaks(buffer),
    data: file.data,
  };
}
