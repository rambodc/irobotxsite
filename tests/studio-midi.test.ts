import { describe, expect, it } from "vitest";
import { assignMidi, cropNotes, DEFAULT_MIDI_MAP, splitNotes, type MidiNote } from "../src/mini-apps/studio/model";
import { parseMidi, preferMpk } from "../src/mini-apps/studio/midi";
import { drumPiece } from "../src/mini-apps/studio/instruments";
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
