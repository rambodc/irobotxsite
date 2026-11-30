import { useEffect, useRef, useState } from "react";
import { encodeMp3, encodeWav, downloadBlob, safeFilename } from "./encode";
import { projectEnd, type Project } from "./model";
import { renderMix } from "./mix";
import type { SampleBank } from "./sampleBank";

export default function ExportDialog({
  project,
  bufferFor,
  bankFor,
  prepare,
  onClose,
}: {
  project: Project;
  bufferFor: (assetId: string) => AudioBuffer | undefined;
  bankFor?: (id: string) => SampleBank | undefined;
  prepare?: () => Promise<void>;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [format, setFormat] = useState<"wav" | "mp3">("wav");
  const [kbps, setKbps] = useState(192);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState("");
  const [ready, setReady] = useState<Blob | null>(null);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    const dialog = dialogRef.current;
    dialog?.showModal();
    return () => {
      alive.current = false;
      dialog?.close();
    };
  }, []);

  async function render() {
    setBusy(true);
    setError("");
    setReady(null);
    setProgress(0.02);
    try {
      if (prepare) await prepare();
      const audio = await renderMix(project, bufferFor, (amount) => {
        if (alive.current) setProgress(amount * (format === "mp3" ? 0.62 : 1));
      }, 48000, bankFor);
      const channels = [audio.getChannelData(0).slice(), audio.numberOfChannels > 1 ? audio.getChannelData(1).slice() : audio.getChannelData(0).slice()];
      const blob =
        format === "wav"
          ? encodeWav(channels, audio.sampleRate)
          : await encodeMp3(channels, audio.sampleRate, kbps, (amount) => {
              if (alive.current) setProgress(0.62 + amount * 0.38);
            });
      if (!alive.current) return;
      setReady(blob);
      setProgress(1);
    } catch (reason) {
      if (alive.current) setError(reason instanceof Error ? reason.message : "The mix could not be rendered.");
    } finally {
      if (alive.current) setBusy(false);
    }
  }

  const seconds = projectEnd(project);
  return (
    <dialog
      className="pulse-dialog"
      ref={dialogRef}
      aria-labelledby="pulse-export-title"
      onCancel={(event) => {
        if (busy) event.preventDefault();
        else onClose();
      }}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void render();
        }}
      >
        <h2 id="pulse-export-title">Export mix</h2>
        <p>
          Offline render of {seconds.toFixed(1)} seconds at 48 kHz, with track levels, pans, fades, and crossfades.
          Mute and solo match what you hear.
        </p>
        <div className="pulse-choices" role="group" aria-label="Format">
          <button type="button" className={format === "wav" ? "on" : ""} aria-pressed={format === "wav"} onClick={() => { setFormat("wav"); setReady(null); }}>
            WAV 16-bit
          </button>
          <button type="button" className={format === "mp3" ? "on" : ""} aria-pressed={format === "mp3"} onClick={() => { setFormat("mp3"); setReady(null); }}>
            MP3
          </button>
        </div>
        {format === "mp3" && (
          <label>
            Bitrate
            <select value={kbps} onChange={(event) => setKbps(Number(event.target.value))} aria-label="MP3 bitrate">
              <option value={128}>128 kbps</option>
              <option value={192}>192 kbps</option>
              <option value={320}>320 kbps</option>
            </select>
          </label>
        )}
        <div className="pulse-progress" aria-hidden="true">
          <b style={{ width: `${Math.round(progress * 100)}%` }} />
        </div>
        {error && (
          <p role="alert">{error}</p>
        )}
        <div className="pulse-dialog-actions">
          <button type="button" onClick={onClose} disabled={busy}>
            Close
          </button>
          {ready ? (
            <button
              type="button"
              className="go"
              onClick={() => downloadBlob(ready, safeFilename(project.name, format))}
            >
              Save {format.toUpperCase()}
            </button>
          ) : (
            <button type="submit" className="go" disabled={busy}>
              {busy ? "Rendering…" : `Render ${format.toUpperCase()}`}
            </button>
          )}
        </div>
      </form>
    </dialog>
  );
}

export function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = dialogRef.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  const rows: [string, string][] = [
    ["Space", "Play or pause"],
    ["S", "Split at the playhead"],
    ["Delete", "Delete selected clips"],
    ["⌘/Ctrl C, X, V, D", "Copy, cut, paste, duplicate"],
    ["⌘/Ctrl Z", "Undo"],
    ["⇧⌘/Ctrl Z", "Redo"],
    ["⌘/Ctrl A", "Select all clips"],
    ["Arrows", "Nudge clips, or move the playhead"],
    ["L", "Toggle the loop"],
    ["M", "Mute tracks of the selection"],
    ["Home / End", "Go to the start or the end"],
    ["Ctrl/⌘ scroll", "Zoom the timeline"],
  ];
  return (
    <dialog className="pulse-dialog" ref={dialogRef} aria-labelledby="pulse-keys-title" onCancel={onClose}>
      <div className="pulse-shortcuts">
        <h2 id="pulse-keys-title">Shortcuts</h2>
        <ul>
          {rows.map(([key, label]) => (
            <li key={key}>
              <span>{label}</span>
              <kbd>{key}</kbd>
            </li>
          ))}
        </ul>
        <div className="pulse-dialog-actions">
          <button type="button" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </dialog>
  );
}
