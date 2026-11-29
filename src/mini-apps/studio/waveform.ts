/** Precomputed peaks and a frequency-coloured waveform bitmap. */

export interface Peaks {
  samplesPerBucket: number;
  buckets: number;
  min: Float32Array;
  max: Float32Array;
  /** 0 = low (magenta), 1 = high (lime). */
  tone: Float32Array;
}

export function computePeaks(buffer: AudioBuffer): Peaks {
  const length = buffer.length;
  const channels = buffer.numberOfChannels;
  const samplesPerBucket = Math.max(64, Math.floor(length / 12000));
  const buckets = Math.max(1, Math.ceil(length / samplesPerBucket));
  const min = new Float32Array(buckets);
  const max = new Float32Array(buckets);
  const tone = new Float32Array(buckets);
  const data: Float32Array[] = [];
  for (let channel = 0; channel < channels; channel++) data.push(buffer.getChannelData(channel));
  const sampleRate = buffer.sampleRate;
  const lowCoef = Math.exp((-2 * Math.PI * 180) / sampleRate);
  const highCoef = Math.exp((-2 * Math.PI * 2200) / sampleRate);
  let lowpass = 0;
  let midpass = 0;
  for (let bucket = 0; bucket < buckets; bucket++) {
    const start = bucket * samplesPerBucket;
    const end = Math.min(length, start + samplesPerBucket);
    let lo = 1;
    let hi = -1;
    let lowEnergy = 0;
    let midEnergy = 0;
    let highEnergy = 0;
    for (let index = start; index < end; index++) {
      let sample = 0;
      for (let channel = 0; channel < channels; channel++) sample += data[channel][index];
      sample /= channels;
      if (sample < lo) lo = sample;
      if (sample > hi) hi = sample;
      lowpass = lowCoef * lowpass + (1 - lowCoef) * sample;
      const rest = sample - lowpass;
      midpass = highCoef * midpass + (1 - highCoef) * rest;
      const high = rest - midpass;
      lowEnergy += lowpass * lowpass;
      midEnergy += midpass * midpass;
      highEnergy += high * high;
    }
    min[bucket] = lo === 1 ? 0 : lo;
    max[bucket] = hi === -1 ? 0 : hi;
    const total = lowEnergy + midEnergy + highEnergy;
    tone[bucket] = total > 1e-10 ? (midEnergy * 0.45 + highEnergy) / total : 0.35;
  }
  return { samplesPerBucket, buckets, min, max, tone };
}

const STOPS: [number, number, number, number][] = [
  [0, 255, 47, 210],
  [0.34, 139, 92, 255],
  [0.67, 37, 232, 255],
  [1, 182, 255, 59],
];

export function toneRGB(amount: number): [number, number, number] {
  const tone = Math.min(1, Math.max(0, amount));
  let index = 0;
  while (index < STOPS.length - 2 && tone > STOPS[index + 1][0]) index++;
  const from = STOPS[index];
  const to = STOPS[index + 1];
  const span = to[0] - from[0] || 1;
  const blend = (tone - from[0]) / span;
  return [
    Math.round(from[1] + (to[1] - from[1]) * blend),
    Math.round(from[2] + (to[2] - from[2]) * blend),
    Math.round(from[3] + (to[3] - from[3]) * blend),
  ];
}

function blend(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
  x: number,
  y: number,
  rgb: [number, number, number],
  alpha: number,
) {
  if (x < 0 || y < 0 || x >= width || y >= height || alpha <= 0) return;
  const offset = (y * width + x) * 4;
  const dst = pixels[offset + 3] / 255;
  const out = alpha + dst * (1 - alpha);
  if (out <= 0.001) return;
  pixels[offset] = (rgb[0] * alpha + pixels[offset] * dst * (1 - alpha)) / out;
  pixels[offset + 1] = (rgb[1] * alpha + pixels[offset + 1] * dst * (1 - alpha)) / out;
  pixels[offset + 2] = (rgb[2] * alpha + pixels[offset + 2] * dst * (1 - alpha)) / out;
  pixels[offset + 3] = out * 255;
}

/** Draw the visible source range into the canvas bitmap. */
export function drawWaveform(
  canvas: HTMLCanvasElement,
  peaks: Peaks,
  sampleRate: number,
  offset: number,
  duration: number,
) {
  const context = canvas.getContext("2d");
  if (!context) return;
  const width = canvas.width;
  const height = canvas.height;
  context.clearRect(0, 0, width, height);
  if (width < 2 || height < 2 || duration <= 0) return;
  const image = context.createImageData(width, height);
  const pixels = image.data;
  const startSample = Math.max(0, offset * sampleRate);
  const endSample = Math.max(startSample + 1, (offset + duration) * sampleRate);
  const mid = height * 0.5;
  const scale = height * 0.46;
  for (let x = 0; x < width; x++) {
    const from = startSample + ((x / width) * (endSample - startSample));
    const to = startSample + (((x + 1) / width) * (endSample - startSample));
    let bucketFrom = Math.floor(from / peaks.samplesPerBucket);
    let bucketTo = Math.floor((to - 1) / peaks.samplesPerBucket);
    bucketFrom = Math.max(0, Math.min(peaks.buckets - 1, bucketFrom));
    bucketTo = Math.max(bucketFrom, Math.min(peaks.buckets - 1, bucketTo));
    let lo = 0;
    let hi = 0;
    let tone = 0;
    let count = 0;
    for (let bucket = bucketFrom; bucket <= bucketTo; bucket++) {
      lo = Math.min(lo, peaks.min[bucket]);
      hi = Math.max(hi, peaks.max[bucket]);
      tone += peaks.tone[bucket];
      count++;
    }
    tone = count ? tone / count : 0.4;
    const rgb = toneRGB(tone);
    const yHi = Math.round(mid - hi * scale);
    const yLo = Math.round(mid - lo * scale);
    const top = Math.max(0, Math.min(yHi, yLo));
    const bottom = Math.min(height - 1, Math.max(yHi, yLo, top + 1));
    for (let glow = -2; glow <= 2; glow++) {
      const spread = glow === 0 ? 0.22 : 0.07;
      for (let y = top; y <= bottom; y++) blend(pixels, width, height, x + glow, y, rgb, spread);
    }
    for (let y = top; y <= bottom; y++) blend(pixels, width, height, x, y, rgb, 0.92);
  }
  const baseline = Math.round(mid);
  for (let x = 0; x < width; x++) blend(pixels, width, height, x, baseline, [255, 255, 255], 0.14);
  context.putImageData(image, 0, 0);
}
