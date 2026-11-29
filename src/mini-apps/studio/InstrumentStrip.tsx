import { INSTRUMENTS, MIDI_TARGETS, type InstrumentId, type MidiTarget, type Track } from "./model";

const PAD_NAMES = ["Kick", "Snare", "Hat", "Open", "Tom", "Clap", "Ride", "Tom"];

export default function InstrumentStrip({
  track,
  learning,
  onInstrument,
  onLearn,
  onPadFile,
  onClearPad,
}: {
  track: Track | null;
  learning: MidiTarget | null;
  onInstrument: (id: InstrumentId | null) => void;
  onLearn: (target: MidiTarget) => void;
  onPadFile: (index: number, file: File) => void;
  onClearPad: (index: number) => void;
}) {
  if (!track) return null;
  return (
    <section className="pulse-inst" aria-label="Instrument">
      <label>
        Sound
        <select
          aria-label={`Sound for ${track.name}`}
          value={track.instrument ?? "audio"}
          onChange={(event) => onInstrument(event.target.value === "audio" ? null : (event.target.value as InstrumentId))}
        >
          <option value="audio">Audio track</option>
          {INSTRUMENTS.map((item) => (
            <option key={item.id} value={item.id}>{item.label}</option>
          ))}
        </select>
      </label>
      <div className="pulse-learn-row">
        {MIDI_TARGETS.map((target) => (
          <button
            key={target.id}
            type="button"
            className={learning === target.id ? "on" : ""}
            aria-pressed={learning === target.id}
            onClick={() => onLearn(target.id)}
          >
            {target.label}
          </button>
        ))}
      </div>
      {track.instrument && (
        <div className="pulse-pads" aria-label="MPK pads">
          {PAD_NAMES.map((name, index) => (
            <label
              key={index}
              className={track.pads[index] ? "pulse-pad loaded" : "pulse-pad"}
              onDragOver={(event) => {
                if (event.dataTransfer.types.includes("Files")) event.preventDefault();
              }}
              onDrop={(event) => {
                event.preventDefault();
                event.stopPropagation();
                const file = event.dataTransfer.files[0];
                if (file) onPadFile(index, file);
              }}
            >
              <span>{index + 1}</span>
              {name}
              <small>{track.pads[index] ? "Sample" : track.instrument === "drums" ? "Kit" : "Empty"}</small>
              <input
                type="file"
                accept="audio/*,.wav,.mp3,.m4a,.ogg,.flac"
                aria-label={`Load a sample on pad ${index + 1}`}
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = "";
                  if (file) onPadFile(index, file);
                }}
              />
              {track.pads[index] && (
                <button type="button" aria-label={`Clear pad ${index + 1}`} onClick={(event) => { event.preventDefault(); onClearPad(index); }}>
                  ×
                </button>
              )}
            </label>
          ))}
        </div>
      )}
      {learning && <p className="pulse-learn-hint">Move a knob on the MPK to assign {learning}.</p>}
    </section>
  );
}
