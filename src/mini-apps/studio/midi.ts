/** Web MIDI input for the Akai MPK Mini, plus any other keyboard that shows up. */

export type MidiStatus = "unsupported" | "denied" | "idle" | "connected";

export type MidiMessage = (
  | { type: "noteon"; note: number; velocity: number; channel: number }
  | { type: "noteoff"; note: number; channel: number }
  | { type: "cc"; cc: number; value: number; channel: number }
  | { type: "bend"; value: number; channel: number }
  | { type: "pressure"; value: number; channel: number }
  | { type: "program"; program: number; channel: number }
) & { timeStamp?: number };

/** Map a MIDI event timestamp onto the arrangement clock, ahead of output latency. */
export function eventPlayhead(input: {
  playheadNow: number;
  performanceNow: number;
  eventTime: number;
  outputLatency: number;
  baseLatency: number;
}): number {
  const age = Math.max(0, (input.performanceNow - input.eventTime) / 1000);
  const latency = Math.max(0, input.outputLatency) + Math.max(0, input.baseLatency);
  return Math.max(0, input.playheadNow - age - latency);
}

/** Pads ship on MIDI channel 10. */
export const PAD_CHANNEL = 9;

/** Factory CC-mode pads: bank A is 16–23, bank B is 24–31. */
export function padCcSlot(cc: number): number | null {
  if (cc < 16 || cc > 31) return null;
  return (cc - 16) % 8;
}

interface MidiPortLike {
  id: string;
  name?: string | null;
  state: string;
  onmidimessage: ((event: { data: Uint8Array; timeStamp?: number }) => void) | null;
}

interface MidiAccessLike {
  inputs: { values: () => Iterable<MidiPortLike> };
  onstatechange: (() => void) | null;
}

export function parseMidi(data: Uint8Array): MidiMessage | null {
  if (data.length < 2) return null;
  const status = data[0] & 0xf0;
  const channel = data[0] & 0x0f;
  const note = data[1];
  const velocity = (data[2] ?? 0) / 127;
  if (status === 0x90 && (data[2] ?? 0) > 0) return { type: "noteon", note, velocity: Math.max(0.05, velocity), channel };
  if (status === 0x80 || (status === 0x90 && (data[2] ?? 0) === 0)) return { type: "noteoff", note, channel };
  if (status === 0xb0 && data.length >= 3) return { type: "cc", cc: note, value: data[2] / 127, channel };
  if (status === 0xe0 && data.length >= 3) {
    const raw = (data[1] & 0x7f) + ((data[2] & 0x7f) << 7);
    return { type: "bend", value: (raw - 8192) / 8192, channel };
  }
  if (status === 0xd0) return { type: "pressure", value: Math.min(1, Math.max(0, note / 127)), channel };
  if (status === 0xc0) return { type: "program", program: note, channel };
  return null;
}

export function preferMpk(inputs: { name?: string | null }[]): number {
  const index = inputs.findIndex((input) => /mpk|akai/i.test(input.name || ""));
  return index >= 0 ? index : 0;
}

export class MidiHub {
  status: MidiStatus = typeof navigator !== "undefined" && "requestMIDIAccess" in navigator ? "idle" : "unsupported";
  deviceName: string | null = null;
  activity = false;
  onMessage: ((message: MidiMessage) => void) | null = null;
  onChange: (() => void) | null = null;
  private access: MidiAccessLike | null = null;
  private bound: MidiPortLike | null = null;
  private timer = 0;

  async request(): Promise<void> {
    const request = (navigator as Navigator & { requestMIDIAccess?: () => Promise<MidiAccessLike> }).requestMIDIAccess;
    if (!request) {
      this.set({ status: "unsupported", deviceName: null });
      return;
    }
    try {
      this.access = await request.call(navigator);
      this.access.onstatechange = () => this.bind();
      this.bind();
    } catch {
      this.set({ status: "denied", deviceName: null });
    }
  }

  close() {
    if (this.bound) this.bound.onmidimessage = null;
    if (this.access) this.access.onstatechange = null;
    window.clearTimeout(this.timer);
  }

  private bind() {
    if (!this.access) return;
    const inputs = [...this.access.inputs.values()].filter((input) => input.state !== "disconnected");
    const chosen = inputs[preferMpk(inputs)] ?? null;
    if (this.bound && this.bound !== chosen) this.bound.onmidimessage = null;
    this.bound = chosen;
    if (!chosen) {
      this.set({ status: "idle", deviceName: null });
      return;
    }
    chosen.onmidimessage = (event) => {
      const message = parseMidi(event.data);
      if (!message) return;
      message.timeStamp = typeof event.timeStamp === "number" ? event.timeStamp : performance.now();
      this.flash();
      this.onMessage?.(message);
    };
    this.set({ status: "connected", deviceName: chosen.name || "MIDI input" });
  }

  private flash() {
    this.activity = true;
    this.onChange?.();
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => {
      this.activity = false;
      this.onChange?.();
    }, 140);
  }

  private set(next: { status: MidiStatus; deviceName: string | null }) {
    this.status = next.status;
    this.deviceName = next.deviceName;
    this.onChange?.();
  }
}
