import { volumeGain, type Project } from "./model";
import { equalPowerPan, scheduleMix, wireMaster, type ScheduledMix } from "./mix";
import type { SampleBank } from "./sampleBank";

export interface Levels {
  peak: number;
  rms: number;
}

/**
 * Live mix engine.
 * Track chain: clip envelopes → track gain → stereo pan → master → soft clip → meter.
 * An insert rack would replace the connection from each track output to the master.
 * A future Web MIDI controller can call play, pause, seek, and setTrackGain.
 */
export class MixEngine {
  readonly ctx: AudioContext;
  private master: GainNode;
  private analyser: AnalyserNode;
  private scheduled: ScheduledMix | null = null;
  private playing = false;
  private originCtx = 0;
  private originPlayhead = 0;
  private project: Project | null = null;
  private bufferFor: (assetId: string) => AudioBuffer | undefined = () => undefined;
  private bankFor: (id: string) => SampleBank | undefined = () => undefined;
  private topology = "";
  private mixSig = "";
  private raf = 0;
  private levels: Levels = { peak: 0, rms: 0 };
  private timeData: Uint8Array<ArrayBuffer>;
  onFrame: (() => void) | null = null;
  /** While true, playback continues past the last clip so a performance can be recorded. */
  keepRunning: () => boolean = () => false;

  constructor() {
    const ctx = new AudioContext({ latencyHint: "interactive" });
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 1024;
    this.analyser.smoothingTimeConstant = 0.75;
    wireMaster(ctx, this.master, this.analyser);
    this.analyser.connect(ctx.destination);
    this.timeData = new Uint8Array(new ArrayBuffer(this.analyser.fftSize));
  }

  get isPlaying(): boolean {
    return this.playing;
  }

  /** Instrument voices and the metronome sum here, ahead of the meter. */
  get mixInput(): GainNode {
    return this.master;
  }

  click(when: number, accent: boolean) {
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = "square";
    osc.frequency.value = accent ? 1760 : 1200;
    const at = Math.max(when, this.ctx.currentTime);
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(accent ? 0.18 : 0.1, at + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.045);
    osc.connect(gain);
    gain.connect(this.master);
    osc.start(at);
    osc.stop(at + 0.06);
  }

  getPlayhead(): number {
    if (!this.playing) return this.originPlayhead;
    return Math.max(0, this.originPlayhead + (this.ctx.currentTime - this.originCtx));
  }

  getLevels(): Levels {
    return this.levels;
  }

  setSampleBanks(bankFor: (id: string) => SampleBank | undefined) {
    this.bankFor = bankFor;
  }

  async play(project: Project, bufferFor: (assetId: string) => AudioBuffer | undefined) {
    this.project = project;
    this.bufferFor = bufferFor;
    await this.ctx.resume();
    this.restart(this.originPlayhead);
  }

  pause() {
    if (this.playing) this.originPlayhead = this.getPlayhead();
    this.playing = false;
    cancelAnimationFrame(this.raf);
    this.stopSources();
    this.levels = { peak: 0, rms: 0 };
    this.onFrame?.();
  }

  stop() {
    this.pause();
    this.originPlayhead = 0;
    this.onFrame?.();
  }

  seek(time: number) {
    const next = Math.max(0, time);
    if (this.playing && this.project) this.restart(next);
    else {
      this.originPlayhead = next;
      this.onFrame?.();
    }
  }

  /** Hear fader, pan, mute, and solo changes without rebuilding clip sources. */
  sync(project: Project, bufferFor: (assetId: string) => AudioBuffer | undefined) {
    this.project = project;
    this.bufferFor = bufferFor;
    if (!this.playing) return;
    const topology = clipTopology(project);
    if (topology !== this.topology || !this.scheduled) {
      this.restart(this.getPlayhead());
      return;
    }
    this.applyMix(project);
  }

  close() {
    this.pause();
    void this.ctx.close();
  }

  private restart(time: number) {
    if (!this.project) return;
    this.stopSources();
    this.originPlayhead = Math.max(0, time);
    this.originCtx = this.ctx.currentTime + 0.025;
    this.topology = clipTopology(this.project);
    const until = Math.max(this.originPlayhead + 0.1, endOf(this.project) + 1);
    this.scheduled = scheduleMix(
      this.ctx,
      this.master,
      this.project,
      this.bufferFor,
      this.originPlayhead,
      until,
      this.originCtx,
      this.bankFor,
    );
    this.mixSig = "";
    this.applyMix(this.project);
    this.playing = true;
    cancelAnimationFrame(this.raf);
    this.raf = requestAnimationFrame(this.tick);
  }

  private applyMix(project: Project) {
    const signature = project.tracks
      .map((track) => `${track.id}:${track.mute ? 1 : 0}:${track.solo ? 1 : 0}:${track.volume.toFixed(3)}:${track.pan.toFixed(3)}`)
      .join("|");
    if (signature === this.mixSig || !this.scheduled) return;
    this.mixSig = signature;
    const soloed = project.tracks.some((track) => track.solo);
    const now = this.ctx.currentTime;
    for (const track of project.tracks) {
      const node = this.scheduled.tracks.get(track.id);
      if (!node) continue;
      const audible = !track.mute && (!soloed || track.solo);
      const pan = equalPowerPan(track.pan);
      node.gain.gain.setTargetAtTime(audible ? volumeGain(track.volume) : 0, now, 0.012);
      node.panLeft.gain.setTargetAtTime(pan.left, now, 0.012);
      node.panRight.gain.setTargetAtTime(pan.right, now, 0.012);
    }
  }

  private tick = () => {
    if (!this.playing || !this.project) return;
    const loop = this.project.loopOn ? this.project.loop : null;
    const time = this.getPlayhead();
    if (loop && loop.end > loop.start + 0.05 && time >= loop.end) {
      this.restart(loop.start);
      return;
    }
    if (!this.keepRunning() && time > endOf(this.project) + 0.08) {
      this.pause();
      this.originPlayhead = 0;
      this.onFrame?.();
      return;
    }
    this.readLevels();
    this.onFrame?.();
    this.raf = requestAnimationFrame(this.tick);
  };

  private readLevels() {
    this.analyser.getByteTimeDomainData(this.timeData);
    let peak = 0;
    let sum = 0;
    for (const value of this.timeData) {
      const sample = Math.abs((value - 128) / 128);
      if (sample > peak) peak = sample;
      sum += sample * sample;
    }
    this.levels = { peak, rms: Math.sqrt(sum / this.timeData.length) };
  }

  private stopSources() {
    if (!this.scheduled) return;
    const time = this.ctx.currentTime;
    for (const source of this.scheduled.sources) {
      try {
        source.stop(time);
      } catch {
        /* already stopped */
      }
      source.disconnect();
    }
    for (const track of this.scheduled.tracks.values()) track.output.disconnect();
    this.scheduled = null;
  }
}

function endOf(project: Project): number {
  return project.clips.reduce((max, clip) => Math.max(max, clip.start + clip.duration), 0);
}

function clipTopology(project: Project): string {
  const tracks = project.tracks.map((track) => track.id).join(",");
  const clips = project.clips
    .map((clip) =>
      [
        clip.id,
        clip.trackId,
        clip.assetId,
        clip.start.toFixed(4),
        clip.offset.toFixed(4),
        clip.duration.toFixed(4),
        clip.fadeIn.toFixed(4),
        clip.fadeOut.toFixed(4),
      ].join(":"),
    )
    .join(";");
  return `${tracks}|${clips}`;
}
