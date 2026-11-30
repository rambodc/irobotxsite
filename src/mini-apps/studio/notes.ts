import { MIN_NOTE, newId, soundingDuration, type MidiControl, type MidiNote } from "./model";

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
  controls: MidiControl[] = [],
): { start: number; duration: number; notes: MidiNote[]; controls: MidiControl[] } | null {
  const closed: MidiNote[] = [
    ...finished.map((note) => ({ ...note, duration: Math.max(MIN_NOTE, note.duration) })),
    ...open
      .filter((note) => end - note.start > 0)
      .map((note) => ({
        id: newId(),
        pitch: note.pitch,
        velocity: note.velocity,
        start: note.start,
        duration: Math.max(MIN_NOTE, end - note.start),
      })),
  ];
  if (!closed.length) return null;
  const start = Math.min(...closed.map((note) => note.start));
  const shiftedNotes = closed.map((note) => ({ ...note, start: note.start - start }));
  let priorSustain = 0;
  const shiftedControls: MidiControl[] = [];
  for (const event of [...controls].sort((a, b) => a.time - b.time)) {
    if (event.time < start) {
      if (event.kind === "sustain") priorSustain = event.value;
      continue;
    }
    shiftedControls.push({ ...event, id: newId(), time: event.time - start });
  }
  if (priorSustain >= 0.5) {
    shiftedControls.unshift({ id: newId(), time: 0, kind: "sustain", value: priorSustain });
  }
  const last = Math.max(
    ...shiftedNotes.map((note) => note.start + soundingDuration(note, shiftedControls)),
    ...shiftedControls.map((event) => event.time),
  );
  return {
    start,
    duration: Math.max(0.05, last + 0.04),
    notes: shiftedNotes,
    controls: shiftedControls,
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
