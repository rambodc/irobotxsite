import { describe, expect, it } from "vitest";
import {
  applyProgram,
  MIN_NOTE,
  soundingDuration,
  volumeGain,
  armForRecord,
  assignMidi,
  catchKnob,
  createProject,
  cropNotes,
  DEFAULT_MIDI_MAP,
  knobReadout,
  sanitizeProject,
  setTrack,
  splitNotes,
  type MidiNote,
  type Project,
  type Track,
} from "../src/mini-apps/studio/model";
import { eventPlayhead, padCcSlot, parseMidi, preferMpk } from "../src/mini-apps/studio/midi";
import { drumPiece, padSlot, velocityGain } from "../src/mini-apps/studio/instruments";
import { realizePerformance } from "../src/mini-apps/studio/notes";

function note(partial: Partial<MidiNote> & Pick<MidiNote, "start" | "duration">): MidiNote {
  return { id: partial.id ?? "n", pitch: partial.pitch ?? 60, velocity: 0.8, ...partial };
}

describe("pulse studio midi", () => {
  it("parses note on, note off, and sustain", () => {
    expect(parseMidi(Uint8Array.from([0x90, 60, 100]))).toMatchObject({ type: "noteon", note: 60 });
    expect(parseMidi(Uint8Array.from([0x90, 60, 0]))?.type).toBe("noteoff");
    expect(parseMidi(Uint8Array.from([0xb0, 64, 127]))).toMatchObject({ type: "cc", cc: 64 });
    expect(parseMidi(Uint8Array.from([0x90]))).toBeNull();
  });

  it("prefers an MPK over other inputs", () => {
    expect(preferMpk([{ name: "IAC" }, { name: "MPK mini 3" }])).toBe(1);
    expect(preferMpk([{ name: "Keyboard" }])).toBe(0);
  });

  it("maps MPK pads onto the drum kit", () => {
    expect(drumPiece(36)).toBe("kick");
    expect(drumPiece(38)).toBe("snare");
    expect(drumPiece(42)).toBe("hat");
  });

  it("splits and trims notes with the clip", () => {
    const notes = [note({ id: "a", start: 0, duration: 1 }), note({ id: "b", start: 0.8, duration: 1 })];
    const parts = splitNotes(notes, 1);
    expect(parts.left[0].duration).toBe(1);
    expect(parts.left[1].duration).toBeCloseTo(0.2);
    expect(parts.right[0].start).toBe(0);
    expect(parts.right[0].duration).toBeCloseTo(0.8);
    const cropped = cropNotes(notes, 0.5, 0.6);
    expect(cropped).toHaveLength(2);
    expect(cropped[0].start).toBe(0);
    expect(cropped[0].duration).toBeCloseTo(0.5);
  });

  it("replaces a learned knob without keeping two targets", () => {
    const map = assignMidi(DEFAULT_MIDI_MAP, 20, "volume");
    expect(map[20]).toBe("volume");
    expect(map[70]).toBeUndefined();
    expect(map[71]).toBe("pan");
  });

  it("parses pitch bend, aftertouch, program change, and both pad banks", () => {
    expect(parseMidi(Uint8Array.from([0xe0, 0, 64]))).toMatchObject({ type: "bend", value: 0 });
    expect(parseMidi(Uint8Array.from([0xd0, 127]))).toMatchObject({ type: "pressure" });
    expect(parseMidi(Uint8Array.from([0xc0, 3]))).toMatchObject({ type: "program", program: 3 });
    expect(padSlot(36)).toBe(0);
    expect(padSlot(44)).toBe(0);
    expect(padSlot(51)).toBe(7);
    expect(padCcSlot(16)).toBe(0);
    expect(padCcSlot(24)).toBe(0);
    expect(padCcSlot(70)).toBeNull();
  });

  it("gives saved Drums, Bass, and Synth Lead tracks a sound, once", () => {
    const bare = (id: string, name: string, instrument?: string) => ({ id, name, color: "#fff", mute: false, solo: false, volume: 0.8, pan: 0, instrument });
    const migrated = sanitizeProject({
      name: "Old mix",
      bpm: 124,
      tracks: [bare("v", "Vocals"), bare("d", "Drums", "keys"), bare("b", "Bass"), bare("s", "Synth Lead"), bare("a", "Audio 5")],
      clips: [],
    } as unknown as Project);
    expect(migrated.tracks.map((track) => track.instrument)).toEqual([null, "drums", "bass", "lead", null]);
    const chosen = setTrack(migrated, "b", { instrument: null });
    expect(sanitizeProject(chosen).tracks.find((track) => track.id === "b")?.instrument).toBeNull();
    expect(sanitizeProject(chosen).tracks.find((track) => track.id === "d")?.instrument).toBe("drums");
  });

  it("repairs a saved mix whose Drums track lost its kit", () => {
    const bare = (id: string, name: string, instrument?: unknown) => ({ id, name, color: "#fff", mute: false, solo: false, volume: 0.8, pan: 0, instrument });
    const repaired = sanitizeProject({
      name: "Untitled mix",
      bpm: 124,
      instrumentsReady: true,
      tracks: [bare("v", "Vocals"), bare("d", "Drums", null), bare("b", "Bass", "nope"), bare("s", "Synth Lead")],
      clips: [],
    } as unknown as Project);
    expect(repaired.tracks.map((track) => track.instrument)).toEqual([null, "drums", "bass", "lead"]);
    expect(repaired.soundRevision).toBe(2);
    const chosen = setTrack(repaired, "b", { instrument: null });
    expect(sanitizeProject(chosen).tracks.find((track) => track.id === "b")?.instrument).toBeNull();
  });

  it("holds a released note until the sustain pedal lifts", () => {
    const note = { start: 0.2, duration: 0.05 };
    const controls = [
      { id: "a", time: 0.1, kind: "sustain" as const, value: 1 },
      { id: "b", time: 0.8, kind: "sustain" as const, value: 0 },
    ];
    expect(soundingDuration(note, controls)).toBeCloseTo(0.6);
    expect(soundingDuration({ start: 0, duration: 0.004 }, [])).toBe(MIN_NOTE);
  });

  it("stamps a MIDI event ahead of output latency", () => {
    expect(eventPlayhead({
      playheadNow: 2,
      performanceNow: 5000,
      eventTime: 4970,
      outputLatency: 0.01,
      baseLatency: 0.005,
    })).toBeCloseTo(2 - 0.03 - 0.015);
  });

  it("keeps soft pad hits and the default fader audible", () => {
    expect(volumeGain(0.8)).toBeCloseTo(1, 5);
    expect(velocityGain(0.15)).toBeGreaterThan(0.55);
    expect(velocityGain(1)).toBeLessThanOrEqual(1.15);
  });

  it("does not let a knob at zero mute a track until it crosses the fader", () => {
    const first = catchKnob(undefined, 0.8, 0);
    expect(first.apply).toBe(false);
    const mid = catchKnob(first.state, 0.8, 0.4);
    expect(mid.apply).toBe(false);
    const crossed = catchKnob(mid.state, 0.8, 0.9);
    expect(crossed.apply).toBe(true);
    expect(knobReadout("Drums", "volume", 0.8)).toBe("Drums volume 0.0 dB");
  });

  it("keeps the drum kit when a pad sends program change", () => {
    const project = createProject();
    const drums = project.tracks.find((track) => track.name === "Drums") as Track;
    const bass = project.tracks.find((track) => track.name === "Bass") as Track;
    expect(applyProgram(project, drums.id, 0).changed).toBe(false);
    expect(applyProgram(project, drums.id, 0).project.tracks.find((track) => track.id === drums.id)?.instrument).toBe("drums");
    const changed = applyProgram(project, bass.id, 2);
    expect(changed.changed).toBe(true);
    expect(changed.project.tracks.find((track) => track.id === bass.id)?.instrument).toBe("pad");
    expect(changed.project.tracks.find((track) => track.id === drums.id)?.instrument).toBe("drums");
  });

  it("arms an existing instrument instead of discarding a recording", () => {
    const project = createProject();
    const vocals = project.tracks[0];
    const armed = armForRecord(project, vocals.id);
    expect(armed?.project.tracks.find((track) => track.instrument)?.armed).toBe(true);
    expect(armed?.project.tracks.find((track) => track.name === "Drums")?.instrument).toBe("drums");
  });

  it("builds a clip from a performance", () => {
    const clip = realizePerformance(
      [{ id: "a", pitch: 60, velocity: 0.5, start: 1, duration: 0.4 }],
      [{ pitch: 64, velocity: 0.9, start: 1.5 }],
      2,
    );
    expect(clip?.start).toBe(1);
    expect(clip?.notes.map((item) => item.pitch)).toEqual([60, 64]);
    expect(clip?.notes[1].duration).toBeCloseTo(0.5);
  });
});
