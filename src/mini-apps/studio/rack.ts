import { cutoffHz, padSlot, paramsOf, startVoice, type Voice } from "./instruments";
import { isAudible, volumeGain, type Project, type Track } from "./model";
import { equalPowerPan } from "./mix";

interface Bus {
  filter: BiquadFilterNode;
  drive: WaveShaperNode;
  gain: GainNode;
  left: GainNode;
  right: GainNode;
  signature: string;
}

/** Live instrument voices, summed into the mix master with the track's level and filter. */
export class InstrumentRack {
  private buses = new Map<string, Bus>();
  private down = new Map<string, { voice: Voice; melodic: boolean }>();
  private sustained = false;
  private pedal = new Set<string>();
  private bend = 0;
  private mod = 0;
  private pressure = 0;
  private last: Project | null = null;

  constructor(
    private ctx: AudioContext,
    private master: AudioNode,
    private bufferFor: (id: string) => AudioBuffer | undefined,
  ) {}

  setBuffers(bufferFor: (id: string) => AudioBuffer | undefined) {
    this.bufferFor = bufferFor;
  }

  sync(project: Project) {
    this.last = project;
    const soloed = project.tracks.some((track) => track.solo);
    for (const track of project.tracks) {
      if (!track.instrument) continue;
      const bus = this.bus(track);
      const audible = isAudible(track, project.tracks) && (!soloed || track.solo);
      bus.gain.gain.setTargetAtTime(audible ? volumeGain(track.volume) : 0, this.ctx.currentTime, 0.01);
      const pan = equalPowerPan(track.pan);
      bus.left.gain.setTargetAtTime(pan.left, this.ctx.currentTime, 0.01);
      bus.right.gain.setTargetAtTime(pan.right, this.ctx.currentTime, 0.01);
      const open = Math.min(1, track.cutoff + this.pressure * 0.3 + this.mod * 0.22);
      bus.filter.frequency.setTargetAtTime(cutoffHz(open), this.ctx.currentTime, 0.015);
      bus.filter.Q.setTargetAtTime(0.4 + track.resonance * 12, this.ctx.currentTime, 0.015);
      const signature = track.drive.toFixed(3);
      if (signature !== bus.signature) {
        bus.drive.curve = driveCurve(track.drive);
        bus.signature = signature;
      }
    }
  }

  noteOn(track: Track, pitch: number, velocity: number) {
    if (!track.instrument) return;
    const key = voiceKey(track.id, pitch);
    this.down.get(key)?.voice.release(this.ctx.currentTime);
    const sample = sampleFor(track, pitch, this.bufferFor);
    const voice = startVoice(
      this.ctx,
      this.bus(track).filter,
      track.instrument,
      pitch,
      velocity,
      this.ctx.currentTime,
      paramsOf(track),
      undefined,
      sample,
    );
    voice.bend(track.instrument === "drums" ? 0 : this.bend);
    voice.vibrato(track.instrument === "drums" ? 0 : this.mod);
    this.down.set(key, { voice, melodic: track.instrument !== "drums" });
    this.pedal.delete(key);
  }

  /** Joystick X. `amount` is -1..1 and becomes ±2 semitones on synth voices. */
  setBend(amount: number) {
    this.bend = Math.max(-1, Math.min(1, amount)) * 2;
    for (const held of this.down.values()) {
      if (held.melodic) held.voice.bend(this.bend);
    }
  }

  /** Joystick Y, CC 1. Opens the filter and adds vibrato. */
  setMod(amount: number) {
    this.mod = Math.max(0, Math.min(1, amount));
    for (const held of this.down.values()) {
      if (held.melodic) held.voice.vibrato(this.mod);
    }
    if (this.last) this.sync(this.last);
  }

  /** Channel aftertouch, from the pads' pressure. */
  setPressure(amount: number) {
    this.pressure = Math.max(0, Math.min(1, amount));
    if (this.last) this.sync(this.last);
  }

  noteOff(track: Track, pitch: number) {
    const key = voiceKey(track.id, pitch);
    if (this.sustained) {
      this.pedal.add(key);
      return;
    }
    this.releaseKey(key);
  }

  sustain(down: boolean) {
    this.sustained = down;
    if (!down) {
      for (const key of this.pedal) this.releaseKey(key);
      this.pedal.clear();
    }
  }

  silence() {
    for (const key of this.down.keys()) this.releaseKey(key);
    this.pedal.clear();
  }

  private releaseKey(key: string) {
    this.down.get(key)?.voice.release(this.ctx.currentTime);
    this.down.delete(key);
  }

  private bus(track: Track): Bus {
    const existing = this.buses.get(track.id);
    if (existing) return existing;
    const filter = this.ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = cutoffHz(track.cutoff);
    const drive = this.ctx.createWaveShaper();
    drive.curve = driveCurve(track.drive);
    const gain = this.ctx.createGain();
    const left = this.ctx.createGain();
    const right = this.ctx.createGain();
    const merger = this.ctx.createChannelMerger(2);
    filter.connect(drive);
    drive.connect(gain);
    gain.connect(left);
    gain.connect(right);
    left.connect(merger, 0, 0);
    right.connect(merger, 0, 1);
    merger.connect(this.master);
    const bus = { filter, drive, gain, left, right, signature: track.drive.toFixed(3) };
    this.buses.set(track.id, bus);
    return bus;
  }
}

function voiceKey(trackId: string, pitch: number): string {
  return `${trackId}:${pitch}`;
}

function sampleFor(track: Track, pitch: number, bufferFor: (id: string) => AudioBuffer | undefined): AudioBuffer | null {
  if (track.instrument !== "sampler") return null;
  const slot = padSlot(pitch) ?? track.pads.findIndex((pad) => pad);
  const id = slot >= 0 ? track.pads[slot] : null;
  return id ? bufferFor(id) ?? null : null;
}

function driveCurve(amount: number): Float32Array<ArrayBuffer> {
  const size = 256;
  const curve = new Float32Array(new ArrayBuffer(size * 4));
  const drive = 1 + amount * 8;
  const norm = Math.tanh(drive);
  for (let index = 0; index < size; index++) {
    const x = (index / (size - 1)) * 2 - 1;
    curve[index] = Math.tanh(x * drive) / norm;
  }
  return curve;
}
