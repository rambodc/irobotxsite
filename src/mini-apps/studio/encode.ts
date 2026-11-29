/** 16-bit PCM WAV and MP3 (lamejs) encoders. Both take planar float channels. */

function writeString(view: DataView, offset: number, value: string) {
  for (let index = 0; index < value.length; index++) view.setUint8(offset + index, value.charCodeAt(index));
}

export function encodeWav(channels: Float32Array[], sampleRate: number): Blob {
  const count = Math.max(1, channels.length);
  const frames = channels[0]?.length ?? 0;
  const block = count * 2;
  const buffer = new ArrayBuffer(44 + frames * block);
  const view = new DataView(buffer);
  writeString(view, 0, "RIFF");
  view.setUint32(4, 36 + frames * block, true);
  writeString(view, 8, "WAVE");
  writeString(view, 12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, count, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * block, true);
  view.setUint16(32, block, true);
  view.setUint16(34, 16, true);
  writeString(view, 36, "data");
  view.setUint32(40, frames * block, true);
  let offset = 44;
  for (let frame = 0; frame < frames; frame++) {
    for (let channel = 0; channel < count; channel++) {
      const sample = Math.max(-1, Math.min(1, channels[channel]?.[frame] ?? 0));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }
  return new Blob([buffer], { type: "audio/wav" });
}

function floatTo16(input: Float32Array): Int16Array {
  const output = new Int16Array(input.length);
  for (let index = 0; index < input.length; index++) {
    const sample = Math.max(-1, Math.min(1, input[index]));
    output[index] = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
  }
  return output;
}

export async function encodeMp3(
  channels: Float32Array[],
  sampleRate: number,
  kbps: number,
  onProgress?: (amount: number) => void,
): Promise<Blob> {
  const { Mp3Encoder } = await import("@breezystack/lamejs");
  const count = channels.length > 1 ? 2 : 1;
  const rate = [32000, 44100, 48000].includes(sampleRate) ? sampleRate : 48000;
  const encoder = new Mp3Encoder(count, rate, kbps);
  const left = floatTo16(channels[0] ?? new Float32Array());
  const right = count > 1 ? floatTo16(channels[1]) : left;
  const block = 1152;
  const parts: Uint8Array[] = [];
  for (let index = 0; index < left.length; index += block) {
    const leftBlock = left.subarray(index, index + block);
    const encoded =
      count > 1 ? encoder.encodeBuffer(leftBlock, right.subarray(index, index + block)) : encoder.encodeBuffer(leftBlock);
    if (encoded.length) parts.push(encoded.slice());
    if (index % (block * 48) === 0) {
      onProgress?.(left.length ? index / left.length : 1);
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }
  const tail = encoder.flush();
  if (tail.length) parts.push(tail.slice());
  const size = parts.reduce((sum, part) => sum + part.length, 0);
  const bytes = new Uint8Array(size);
  let cursor = 0;
  for (const part of parts) {
    bytes.set(part, cursor);
    cursor += part.length;
  }
  onProgress?.(1);
  return new Blob([bytes], { type: "audio/mpeg" });
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function safeFilename(name: string, extension: string): string {
  const base = name.trim().replace(/[^\w.-]+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "");
  return `${base || "pulse-mix"}.${extension}`;
}
