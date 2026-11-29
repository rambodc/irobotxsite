import { useEffect, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import { beatLength, type Clip, type MidiNote } from "./model";
import { deleteMidiNotes, moveMidiNote, resizeMidiNote, setMidiVelocity } from "./notes";

const LOW = 36;
const HIGH = 84;
const ROW = 14;

export default function PianoRoll({
  clip,
  bpm,
  onChange,
  onClose,
}: {
  clip: Clip;
  bpm: number;
  onChange: (notes: MidiNote[]) => void;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [selected, setSelected] = useState<string | null>(clip.notes?.[0]?.id ?? null);
  const notes = clip.notes ?? [];
  const beat = beatLength(bpm);
  const px = Math.max(70, Math.min(160, 720 / Math.max(1, clip.duration / beat)));
  const width = Math.max(480, clip.duration * px);
  const selectedNote = notes.find((note) => note.id === selected) ?? null;

  useEffect(() => {
    const dialog = dialogRef.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);

  function update(next: MidiNote[]) {
    onChange(next);
  }

  function begin(event: ReactPointerEvent, note: MidiNote, edge: boolean) {
    event.stopPropagation();
    event.preventDefault();
    setSelected(note.id);
    const originX = event.clientX;
    const originY = event.clientY;
    const origin = note;
    const move = (ev: PointerEvent) => {
      if (edge) {
        update(resizeMidiNote(notes, origin.id, origin.duration + (ev.clientX - originX) / px));
        return;
      }
      const start = Math.min(clip.duration - 0.03, origin.start + (ev.clientX - originX) / px);
      const pitch = origin.pitch - Math.round((ev.clientY - originY) / ROW);
      update(moveMidiNote(notes, origin.id, start, pitch));
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }

  return (
    <dialog className="pulse-dialog pulse-roll-dialog" ref={dialogRef} aria-labelledby="pulse-roll-title" onCancel={onClose}>
      <div className="pulse-roll">
        <header>
          <h2 id="pulse-roll-title">{clip.name}</h2>
          <button type="button" onClick={onClose}>Close</button>
        </header>
        <div className="pulse-roll-grid" style={{ width }}>
          {Array.from({ length: HIGH - LOW + 1 }, (_, index) => {
            const pitch = HIGH - index;
            const black = [1, 3, 6, 8, 10].includes(pitch % 12);
            return <div key={pitch} className={black ? "pulse-key black" : "pulse-key"} style={{ height: ROW }}>{pitch % 12 === 0 ? `C${Math.floor(pitch / 12) - 1}` : ""}</div>;
          })}
          <div className="pulse-roll-notes" style={{ width, height: (HIGH - LOW + 1) * ROW }}>
            {notes.map((note) => (
              <button
                key={note.id}
                type="button"
                className={note.id === selected ? "pulse-note on" : "pulse-note"}
                style={{
                  left: note.start * px,
                  width: Math.max(8, note.duration * px),
                  top: (HIGH - note.pitch) * ROW,
                  height: ROW - 2,
                }}
                aria-label={`Note ${note.pitch}`}
                onPointerDown={(event) => begin(event, note, false)}
              >
                <span className="pulse-note-edge" onPointerDown={(event) => begin(event, note, true)} />
              </button>
            ))}
          </div>
        </div>
        {selectedNote && (
          <label className="pulse-roll-velocity">
            Velocity
            <input
              type="range"
              min={0.05}
              max={1}
              step={0.01}
              value={selectedNote.velocity}
              aria-label="Note velocity"
              onChange={(event) => update(setMidiVelocity(notes, selectedNote.id, Number(event.target.value)))}
            />
            <button type="button" onClick={() => { update(deleteMidiNotes(notes, [selectedNote.id])); setSelected(null); }}>
              Delete note
            </button>
          </label>
        )}
      </div>
    </dialog>
  );
}
