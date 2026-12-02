import { cutoffHz, driveCurve, padSlot, paramsOf, scheduleMidiNotes } from "./instruments";
import type { SampleBank } from "./sampleBank";
import {
  clipGainAt,
  isAudible,
  isMidiClip,
  projectEnd,
  volumeGain,
  type Clip,
  type Project,
  type Track,
} from "./model";

export interface ScheduledTrack {
  gain: GainNode;
  panLeft: GainNode;
  panRight: GainNode;
  /** Future insert effects sit between this node and the master. */
  output: AudioNode;
}

export function equalPowerPan(value: number): { left: number; right: number } {
  const angle = ((Math.min(1, Math.max(-1, value)) + 1) * Math.PI) / 4;
  return { left: Math.cos(angle), right: Math.sin(angle) };
}

export interface ScheduledMix {
  sources: AudioBufferSourceNode[];
  tracks: Map<string, ScheduledTrack>;
}

const EDGE = 0.004;

function makeSoftClip(ctx: BaseAudioContext): WaveShaperNode {
  const shaper = ctx.createWaveShaper();
  const size = 1024;
  const curve = new Float32Array(size);
  const drive = 1.35;
  const norm = Math.tanh(drive);
  for (let index = 0; index < size; index++) {
    const x = (index / (size - 1)) * 2 - 1;
    curve[index] = Math.tanh(x * drive) / norm;
  }
  shaper.curve = curve;
  shaper.oversample = "none";
  return shaper;
}

function shapedGain(clip: Clip, same: Clip[], time: number, from: number, to: number): number {
  let gain = clipGainAt(clip, time, same);
  const attack = time - from;
  const release = to - time;
  if (attack < EDGE) gain *= Math.max(0, attack / EDGE);
  if (release < EDGE) gain *= Math.max(0, release / EDGE);
  return Math.min(1, Math.max(0, gain));
}

function gainPoints(clip: Clip, same: Clip[], from: number, to: number): { t: number; g: number }[] {
  const marks = [from, to];
  const add = (time: number) => {
    if (time > from && time < to) marks.push(time);
  };
  add(from + EDGE);
  add(to - EDGE);
  add(clip.start + clip.fadeIn);
  add(clip.start + clip.duration - clip.fadeOut);
  for (const other of same) {
    if (other.id === clip.id) continue;
    const overlapStart = Math.max(clip.start, other.start);
    const overlapEnd = Math.min(clip.start + clip.duration, other.start + other.duration);
    if (overlapEnd - overlapStart < 0.0005) continue;
    for (let step = 0; step <= 12; step++) add(overlapStart + ((overlapEnd - overlapStart) * step) / 12);
  }
  for (let time = from + 0.03; time < to; time += 0.03) marks.push(time);
  marks.sort((a, b) => a - b);
  const points: { t: number; g: number }[] = [];
  let previous = -Infinity;
  for (const time of marks) {
    if (time - previous < 0.0004) continue;
    previous = time;
    points.push({ t: time, g: shapedGain(clip, same, time, from, to) });
  }
  return points;
}

function applyGain(
  param: AudioParam,
  points: { t: number; g: number }[],
  when: number,
  origin: number,
  now: number,
) {
  if (!points.length) return;
  const at = (time: number) => Math.max(now, when + (time - origin));
  const first = Number.isFinite(points[0].g) ? Math.min(1, Math.max(0, points[0].g)) : 0;
  param.setValueAtTime(first, now);
  let previous = now;
  for (const point of points) {
    const time = at(point.t);
    if (time <= previous + 0.0005) continue;
    const gain = Number.isFinite(point.g) ? Math.min(1, Math.max(0, point.g)) : 0;
    param.linearRampToValueAtTime(gain, time);
    previous = time;
  }
}

/** Schedule every clip. Track `output` is the master send; mute is track gain. */
export function scheduleMix(
  ctx: BaseAudioContext,
  master: AudioNode,
  project: Project,
  bufferFor: (assetId: string) => AudioBuffer | undefined,
  from: number,
  until: number,
  when: number,
  bankFor: (id: string) => SampleBank | undefined = () => undefined,
): ScheduledMix {
  const sources: AudioBufferSourceNode[] = [];
  const tracks = new Map<string, ScheduledTrack>();
  const now = ctx.currentTime;
  for (const track of project.tracks) {
    const gain = ctx.createGain();
    gain.gain.value = isAudible(track, project.tracks) ? volumeGain(track.volume) : 0;
    const panLeft = ctx.createGain();
    const panRight = ctx.createGain();
    const merger = ctx.createChannelMerger(2);
    const pan = equalPowerPan(track.pan);
    panLeft.gain.value = pan.left;
    panRight.gain.value = pan.right;
    gain.connect(panLeft);
    gain.connect(panRight);
    panLeft.connect(merger, 0, 0);
    panRight.connect(merger, 0, 1);
    merger.connect(master);
    tracks.set(track.id, { gain, panLeft, panRight, output: merger });
    const same = project.clips.filter((clip) => clip.trackId === track.id);
    for (const clip of same) {
      if (clip.muted) continue;
      if (isMidiClip(clip) && track.instrument && clip.notes) {
        const input = ctx.createGain();
        const filter = ctx.createBiquadFilter();
        filter.type = "lowpass";
        filter.frequency.value = cutoffHz(track.cutoff);
        filter.Q.value = 0.4 + track.resonance * 12;
        const drive = ctx.createWaveShaper();
        drive.curve = driveCurve(track.drive);
        input.connect(filter);
        filter.connect(drive);
        drive.connect(gain);
        const controls = clip.controls ?? [];
        scheduleExpression(filter, track, controls, clip.start, from, when);
        scheduleMidiNotes(
          ctx,
          input,
          track.instrument,
          clip.notes,
          clip.start,
          paramsOf(track),
          from,
          until,
          when,
          (pitch) => padSample(track, pitch, bufferFor),
          controls,
          track.instrument ? bankFor(track.instrument) : undefined,
        );
        continue;
      }
      const buffer = bufferFor(clip.assetId);
      if (!buffer) continue;
      const clipEnd = clip.start + clip.duration;
      if (clipEnd <= from + 0.001 || clip.start >= until) continue;
      const skip = Math.max(0, from - clip.start);
      let playStart = clip.start + skip;
      let playEnd = Math.min(clipEnd, until);
      let offset = clip.offset + skip;
      let duration = playEnd - playStart;
      let startAt = when + (playStart - from);
      if (startAt < now) {
        const late = now - startAt;
        offset += late;
        duration -= late;
        playStart += late;
        startAt = now;
      }
      const available = buffer.duration - offset;
      if (duration <= 0.01 || available <= 0.01) continue;
      duration = Math.min(duration, available);
      playEnd = playStart + duration;
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      const envelope = ctx.createGain();
      applyGain(envelope.gain, gainPoints(clip, same, playStart, playEnd), when, from, now);
      source.connect(envelope);
      envelope.connect(gain);
      source.start(startAt, offset, duration);
      sources.push(source);
    }
  }
  return { sources, tracks };
}

export async function renderMix(
  project: Project,
  bufferFor: (assetId: string) => AudioBuffer | undefined,
  onProgress?: (amount: number) => void,
  sampleRate = 48000,
  bankFor: (id: string) => SampleBank | undefined = () => undefined,
): Promise<AudioBuffer> {
  const end = Math.max(0.25, projectEnd(project) + 0.02);
  const offline = new OfflineAudioContext(2, Math.ceil(end * sampleRate), sampleRate);
  const master = offline.createGain();
  wireMaster(offline, master, offline.destination);
  scheduleMix(offline, master, project, bufferFor, 0, end, 0, bankFor);
  onProgress?.(0.08);
  const rendered = await offline.startRendering();
  onProgress?.(1);
  return rendered;
}

export function makeLimiter(ctx: BaseAudioContext): DynamicsCompressorNode {
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -8;
  limiter.knee.value = 6;
  limiter.ratio.value = 12;
  limiter.attack.value = 0.003;
  limiter.release.value = 0.12;
  return limiter;
}

/** Master gain, then a limiter and makeup so the mix is loud without crossing full scale. */
export function wireMaster(ctx: BaseAudioContext, master: GainNode, destination: AudioNode): AudioNode {
  master.gain.value = 1;
  const limiter = makeLimiter(ctx);
  const makeup = ctx.createGain();
  makeup.gain.value = 1.45;
  const clip = makeSoftClip(ctx);
  master.connect(limiter);
  limiter.connect(makeup);
  makeup.connect(clip);
  clip.connect(destination);
  return clip;
}

export { makeSoftClip };

function scheduleExpression(
  filter: BiquadFilterNode,
  track: Track,
  controls: { time: number; kind: string; value: number }[],
  clipStart: number,
  from: number,
  when: number,
) {
  let mod = 0;
  let pressure = 0;
  const marks = [{ time: Math.max(from, clipStart), mod, pressure }];
  for (const event of [...controls].sort((a, b) => a.time - b.time)) {
    if (event.kind !== "mod" && event.kind !== "pressure") continue;
    if (event.kind === "mod") mod = event.value;
    if (event.kind === "pressure") pressure = event.value;
    marks.push({ time: clipStart + event.time, mod, pressure });
  }
  for (const mark of marks) {
    const hz = cutoffHz(Math.min(1, track.cutoff + mark.pressure * 0.3 + mark.mod * 0.22));
    filter.frequency.setTargetAtTime(hz, Math.max(0, when + (mark.time - from)), 0.015);
  }
}

function padSample(track: Track, pitch: number, bufferFor: (assetId: string) => AudioBuffer | undefined): AudioBuffer | null {
  if (track.instrument !== "sampler") return null;
  const slot = padSlot(pitch) ?? track.pads.findIndex((pad) => pad);
  const id = slot >= 0 ? track.pads[slot] : null;
  return id ? bufferFor(id) ?? null : null;
}
