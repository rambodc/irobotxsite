import { newId, type MidiNote } from "./model";

export interface OpenNote {
  pitch: number;
  velocity: number;
  start: number;
}

/** Turn note-on/note-off pairs into clip-relative notes. Open notes are closed at `end`. */
/** Absolute-time note-ons become one clip whose notes are relative to its start. */
export function realizePerformance(
  finished: MidiNote[],
  open: OpenNote[],
  end: number,
): { start: number; duration: number; notes: MidiNote[] } | null {
  const closed: MidiNote[] = [
    ...finished,
    ...open
      .filter((note) => end - note.start >= 0.02)
      .map((note) => ({
        id: newId(),
        pitch: note.pitch,
        velocity: note.velocity,
        start: note.start,
        duration: end - note.start,
      })),
  ];
  if (!closed.length) return null;
  const start = Math.min(...closed.map((note) => note.start));
  const last = Math.max(...closed.map((note) => note.start + note.duration));
  return {
    start,
    duration: Math.max(0.05, last - start + 0.04),
    notes: closed.map((note) => ({ ...note, start: note.start - start })),
  };
}

export function moveMidiNote(notes: MidiNote[], id: string, start: number, pitch: number): MidiNote[] {
  return notes.map((note) =>
    note.id === id
      ? { ...note, start: Math.max(0, start), pitch: Math.min(127, Math.max(0, Math.round(pitch))) }
      : note,
  );
}

export function resizeMidiNote(notes: MidiNote[], id: string, duration: number): MidiNote[] {
  return notes.map((note) => (note.id === id ? { ...note, duration: Math.max(0.03, duration) } : note));
}

export function setMidiVelocity(notes: MidiNote[], id: string, velocity: number): MidiNote[] {
  const value = Math.min(1, Math.max(0.05, velocity));
  return notes.map((note) => (note.id === id ? { ...note, velocity: value } : note));
}

export function deleteMidiNotes(notes: MidiNote[], ids: string[]): MidiNote[] {
  const selected = new Set(ids);
  return notes.filter((note) => !selected.has(note.id));
}
