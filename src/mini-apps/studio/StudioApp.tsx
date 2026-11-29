import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  Copy,
  FolderOpen,
  Keyboard,
  Plus,
  Redo2,
  Scissors,
  Trash2,
  Undo2,
} from "lucide-react";
import type { Profile } from "../../api";
import { Link } from "../../App";
import {
  addTrack,
  clampBpm,
  copyClips,
  deleteClips,
  duplicateClips,
  historyReducer,
  initialHistory,
  loopFromPlayhead,
  moveClips,
  pasteClips,
  placeClips,
  projectEnd,
  removeTrack,
  sanitizeProject,
  setTrack,
  snapTime,
  splitAt,
  type ClipboardClip,
  type History,
  type Project,
} from "./model";
import { decodeFile, decodeStored, isAudioFile, type Asset } from "./assets";
import { MixEngine } from "./engine";
import { clearStored, loadStored, saveStored } from "./store";
import Timeline from "./Timeline";
import Transport from "./Transport";
import ExportDialog, { ShortcutsDialog } from "./ExportDialog";
import "./studio.css";

type Dialog = "export" | "keys" | null;

interface StudioActions {
  togglePlay: () => Promise<void>;
  undo: () => void;
  redo: () => void;
  split: () => void;
  copy: (cut?: boolean) => void;
  paste: () => void;
  duplicate: () => void;
  removeSelected: () => void;
  nudge: (dx: number, rows: number) => void;
  commit: (project: Project, nextSelection?: string[]) => void;
  seek: (time: number) => void;
}

function readNumber(key: string, fallback: number, min: number, max: number): number {
  try {
    const stored = localStorage.getItem(key);
    if (stored == null || stored === "") return fallback;
    const value = Number(stored);
    if (value >= min && value <= max) return value;
  } catch {
    /* Storage can be blocked. The editor still runs in memory. */
  }
  return fallback;
}

function initials(name: string, email: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  if (parts[0]) return parts[0].slice(0, 2).toUpperCase();
  return email.slice(0, 2).toUpperCase();
}

function Orbs() {
  return (
    <div className="pulse-orbs" aria-hidden="true">
      <div className="pulse-orb" style={{ width: 620, height: 520, left: -160, top: -180, background: "#5b2bff" }} />
      <div className="pulse-orb" style={{ width: 560, height: 480, right: -120, bottom: -200, background: "#ff1fb4", opacity: 0.38 }} />
      <div className="pulse-orb" style={{ width: 520, height: 360, left: 520, top: 300, background: "#00c8ff", opacity: 0.22 }} />
    </div>
  );
}

export default function StudioApp({ profile }: { profile: Profile }) {
  const [desktop, setDesktop] = useState(() => window.matchMedia("(min-width: 1024px)").matches);
  const [boot, setBoot] = useState<"loading" | "ready">("loading");
  const [history, dispatch] = useState<History>(() => initialHistory());
  const [draft, setDraft] = useState<Project | null>(null);
  const [selection, setSelection] = useState<string[]>([]);
  const [assets, setAssets] = useState<Asset[]>([]);
  const [snap, setSnap] = useState(() => readNumber("pulse-studio-snap", 1, 0, 1) === 1);
  const [pxPerSec, setPxPerSec] = useState(() => readNumber("pulse-studio-zoom", 88, 18, 360));
  const [playing, setPlaying] = useState(false);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [toast, setToast] = useState("");
  const [saved, setSaved] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [dropTrack, setDropTrack] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const engineRef = useRef<MixEngine | null>(null);
  const playingRef = useRef(false);
  const dragDepth = useRef(0);
  const board = useRef<ClipboardClip[]>([]);
  const loaded = useRef(false);
  const actions = useRef<StudioActions | null>(null);
  const view = draft ?? history.present;
  const assetMap = useMemo(() => new Map(assets.map((asset) => [asset.id, asset])), [assets]);
  const assetMapRef = useRef(assetMap);
  const live = useRef({ view, selection, snap, pxPerSec, dialog, desktop, boot });
  const readPlayhead = useCallback(() => engineRef.current?.getPlayhead() ?? 0, []);
  const readLevels = useCallback(() => engineRef.current?.getLevels() ?? { peak: 0, rms: 0 }, []);
  const playback = useRef({
    playing: false,
    follow: true,
    pxPerSec,
    getPlayhead: readPlayhead,
  });

  function engine(): MixEngine {
    if (!engineRef.current) {
      const created = new MixEngine();
      created.onFrame = () => {
        const now = created.isPlaying;
        if (playingRef.current !== now) {
          playingRef.current = now;
          setPlaying(now);
        }
      };
      engineRef.current = created;
    }
    return engineRef.current;
  }

  function bufferFor(id: string): AudioBuffer | undefined {
    return assetMapRef.current.get(id)?.buffer;
  }

  function commit(project: Project, nextSelection?: string[]) {
    setDraft(null);
    if (nextSelection !== undefined) setSelection(nextSelection);
    dispatch((current) => historyReducer(current, { type: "commit", project }));
    setSaved(false);
  }

  function playhead(): number {
    return engineRef.current?.getPlayhead() ?? 0;
  }

  async function togglePlay() {
    const eng = engine();
    if (eng.isPlaying) {
      eng.pause();
      playingRef.current = false;
      setPlaying(false);
      return;
    }
    playback.current.follow = true;
    try {
      await eng.play(live.current.view, bufferFor);
      playingRef.current = true;
      setPlaying(true);
    } catch {
      setToast("Playback couldn't start. Click the page and try again.");
    }
  }

  function seek(time: number) {
    playback.current.follow = true;
    engine().seek(Math.max(0, time));
  }

  function undo() {
    setDraft(null);
    setSelection([]);
    dispatch((current) => historyReducer(current, { type: "undo" }));
  }

  function redo() {
    setDraft(null);
    setSelection([]);
    dispatch((current) => historyReducer(current, { type: "redo" }));
  }

  function split() {
    const result = splitAt(live.current.view, live.current.selection, playhead());
    if (!result.ids.length) {
      setToast("Move the playhead over a clip, then split.");
      return;
    }
    commit(result.project, result.ids);
  }

  function duplicate() {
    const result = duplicateClips(live.current.view, live.current.selection);
    if (!result.ids.length) return;
    commit(result.project, result.ids);
  }

  function removeSelected() {
    if (!live.current.selection.length) return;
    commit(deleteClips(live.current.view, live.current.selection), []);
  }

  function copy(cut = false) {
    const copied = copyClips(live.current.view, live.current.selection);
    if (!copied.length) return;
    board.current = copied;
    if (cut) removeSelected();
    else setToast(`Copied ${copied.length} clip${copied.length === 1 ? "" : "s"}`);
  }

  function paste() {
    const result = pasteClips(live.current.view, board.current, playhead());
    if (!result.ids.length) return;
    commit(result.project, result.ids);
  }

  function nudge(dx: number, rows: number) {
    const current = live.current;
    if (!current.selection.length) {
      if (rows === 0) {
        const step = current.snap ? 60 / current.view.bpm : 0.05;
        seek(playhead() + dx * step);
      }
      return;
    }
    const step = (current.snap ? 60 / current.view.bpm : 0.05) * dx;
    const origins = current.view.clips
      .filter((clip) => current.selection.includes(clip.id))
      .map((clip) => ({
        id: clip.id,
        start: clip.start,
        trackIndex: Math.max(0, current.view.tracks.findIndex((track) => track.id === clip.trackId)),
      }));
    commit(moveClips(current.view, origins, step, rows));
  }

  async function importFiles(files: File[], trackId: string | null, time: number) {
    const audio = files.filter(isAudioFile);
    if (!audio.length) {
      setToast("Drop an audio file — WAV, MP3, M4A, FLAC, OGG, or AIFF.");
      return;
    }
    setToast("Decoding audio…");
    const decoded: Asset[] = [];
    const failed: string[] = [];
    const ctx = engine().ctx;
    for (const file of audio) {
      try {
        decoded.push(await decodeFile(file, ctx));
      } catch {
        failed.push(file.name);
      }
    }
    if (!decoded.length) {
      setToast(`Couldn't decode ${failed.join(", ")}`);
      return;
    }
    setAssets((current) => [...current, ...decoded]);
    const current = live.current.view;
    const placed = placeClips(
      current,
      decoded.map((asset) => ({ assetId: asset.id, name: asset.name, duration: asset.duration })),
      trackId,
      snapTime(time, current.bpm, live.current.snap),
    );
    commit(placed.project, placed.ids);
    setToast(
      failed.length
        ? `Imported ${decoded.length}. Skipped ${failed.join(", ")}.`
        : `Imported ${decoded.length} file${decoded.length === 1 ? "" : "s"}.`,
    );
  }

  useLayoutEffect(() => {
    assetMapRef.current = assetMap;
    live.current = { view, selection, snap, pxPerSec, dialog, desktop, boot };
    playback.current.playing = playing;
    playback.current.pxPerSec = pxPerSec;
    playback.current.getPlayhead = readPlayhead;
    actions.current = { togglePlay, undo, redo, split, copy, paste, duplicate, removeSelected, nudge, commit, seek };
  });

  function timeAt(clientX: number, clientY: number): number {
    const el = document.elementFromPoint(clientX, clientY);
    const lanes = document.querySelector(".pulse-lanes");
    if (!el?.closest("[data-time]") || !(lanes instanceof HTMLElement)) return playhead();
    return Math.max(0, (clientX - lanes.getBoundingClientRect().left) / live.current.pxPerSec);
  }

  useEffect(() => {
    const media = window.matchMedia("(min-width: 1024px)");
    const update = () => setDesktop(media.matches);
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  useEffect(() => () => engineRef.current?.close(), []);

  useEffect(() => {
    if (!desktop || loaded.current) return;
    let cancel = false;
    void (async () => {
      try {
        const stored = await loadStored();
        if (cancel || !stored) return;
        const ctx = engine().ctx;
        const decoded: Asset[] = [];
        for (const file of stored.files) {
          if (cancel) return;
          try {
            decoded.push(await decodeStored(file, ctx));
          } catch {
            /* Skip a file the browser can no longer decode. */
          }
        }
        if (cancel) return;
        const ids = new Set(decoded.map((asset) => asset.id));
        const project = sanitizeProject(stored.project);
        project.clips = project.clips.filter((clip) => ids.has(clip.assetId));
        dispatch({ past: [], present: project, future: [] });
        setAssets(decoded);
      } catch {
        /* Keep the in-memory project when storage is unavailable. */
      } finally {
        if (!cancel) {
          loaded.current = true;
          setBoot("ready");
        }
      }
    })();
    return () => {
      cancel = true;
    };
  }, [desktop]);

  useEffect(() => {
    if (boot !== "ready") return;
    engineRef.current?.sync(view, bufferFor);
  }, [view, assets, boot]);

  useEffect(() => {
    if (boot !== "ready" || !desktop) return;
    const timer = window.setTimeout(() => {
      void saveStored(
        history.present,
        assets.map((asset) => ({ id: asset.id, name: asset.name, type: asset.type, data: asset.data })),
      )
        .then(() => setSaved(true))
        .catch(() => setSaved(false));
    }, 700);
    return () => window.clearTimeout(timer);
  }, [history.present, assets, boot, desktop]);

  useEffect(() => {
    try {
      localStorage.setItem("pulse-studio-snap", snap ? "1" : "0");
      localStorage.setItem("pulse-studio-zoom", String(pxPerSec));
    } catch {
      /* Ignore storage failures. */
    }
  }, [snap, pxPerSec]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(""), 3400);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) return;
      if (!live.current.desktop || live.current.boot !== "ready") return;
      if (live.current.dialog && event.key !== "Escape") return;
      const run = actions.current;
      if (!run) return;
      const meta = event.metaKey || event.ctrlKey;
      const key = event.key.toLowerCase();
      if (event.code === "Space") {
        event.preventDefault();
        if (!event.repeat) void run.togglePlay();
        return;
      }
      if (event.key === "Escape") {
        setDialog(null);
        setSelection([]);
        return;
      }
      if (meta && key === "z") {
        event.preventDefault();
        if (event.shiftKey) run.redo();
        else run.undo();
        return;
      }
      if (meta && key === "y") {
        event.preventDefault();
        run.redo();
        return;
      }
      if (meta && key === "c") {
        event.preventDefault();
        run.copy(false);
        return;
      }
      if (meta && key === "x") {
        event.preventDefault();
        run.copy(true);
        return;
      }
      if (meta && key === "v") {
        event.preventDefault();
        run.paste();
        return;
      }
      if (meta && key === "d") {
        event.preventDefault();
        run.duplicate();
        return;
      }
      if (meta && key === "a") {
        event.preventDefault();
        setSelection(live.current.view.clips.map((clip) => clip.id));
        return;
      }
      if (!meta && key === "s") {
        event.preventDefault();
        run.split();
        return;
      }
      if (!meta && key === "l" && !event.repeat) {
        run.commit({ ...live.current.view, loopOn: !live.current.view.loopOn });
        return;
      }
      if (!meta && key === "m" && !event.repeat) {
        const ids = new Set(
          live.current.view.clips.filter((clip) => live.current.selection.includes(clip.id)).map((clip) => clip.trackId),
        );
        let next = live.current.view;
        for (const id of ids) {
          const track = next.tracks.find((item) => item.id === id);
          if (track) next = setTrack(next, id, { mute: !track.mute });
        }
        if (next !== live.current.view) run.commit(next);
        return;
      }
      if (event.key === "Delete" || event.key === "Backspace") {
        event.preventDefault();
        run.removeSelected();
        return;
      }
      if (event.key === "Home") {
        event.preventDefault();
        run.seek(0);
        return;
      }
      if (event.key === "End") {
        event.preventDefault();
        run.seek(projectEnd(live.current.view));
        return;
      }
      if (event.key === "?" || (event.shiftKey && event.key === "/")) {
        setDialog("keys");
        return;
      }
      if (key === "arrowleft") run.nudge(event.shiftKey ? -4 : -1, 0);
      else if (key === "arrowright") run.nudge(event.shiftKey ? 4 : 1, 0);
      else if (key === "arrowup") run.nudge(0, -1);
      else if (key === "arrowdown") run.nudge(0, 1);
      else return;
      event.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  function zoomTo(next: number) {
    const scroll = document.querySelector(".pulse-scroll");
    const current = pxPerSec;
    setPxPerSec(next);
    if (scroll instanceof HTMLElement) {
      const time = scroll.scrollLeft / current;
      requestAnimationFrame(() => {
        scroll.scrollLeft = Math.max(0, time * next);
      });
    }
  }

  async function newProject() {
    if (view.clips.length && !window.confirm("Start a new mix? The current project on this device will be cleared.")) return;
    engineRef.current?.stop();
    playingRef.current = false;
    setPlaying(false);
    await clearStored().catch(() => undefined);
    setAssets([]);
    setSelection([]);
    setDraft(null);
    dispatch(initialHistory());
    setToast("New mix");
  }

  if (!desktop) {
    return (
      <div className="pulse narrow">
        <Orbs />
        <section className="pulse-gate">
          <div className="pulse-mark" aria-hidden="true"><i /></div>
          <h1>Open Pulse Studio on a desktop</h1>
          <p>
            The editor needs a wider screen for the timeline, faders, and transport. Open this page on a
            laptop or desktop display to arrange and export your mix.
          </p>
          <p>
            <Link to="/portal">Back to mini apps</Link>
          </p>
        </section>
      </div>
    );
  }

  const selectedCount = view.clips.filter((clip) => selection.includes(clip.id)).length;
  return (
    <div
      className="pulse"
      role="application"
      aria-label="Pulse Studio"
      onDragEnter={(event) => {
        if (!event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        dragDepth.current += 1;
        setDragging(true);
      }}
      onDragLeave={() => {
        dragDepth.current = Math.max(0, dragDepth.current - 1);
        if (dragDepth.current === 0) {
          setDragging(false);
          setDropTrack(null);
        }
      }}
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "copy";
        const track = document.elementFromPoint(event.clientX, event.clientY)?.closest("[data-track-id]")?.getAttribute("data-track-id") ?? null;
        setDropTrack((current) => (current === track ? current : track));
      }}
      onDrop={(event) => {
        event.preventDefault();
        dragDepth.current = 0;
        setDragging(false);
        const track = dropTrack;
        setDropTrack(null);
        if (boot !== "ready") return;
        void importFiles([...event.dataTransfer.files], track, timeAt(event.clientX, event.clientY));
      }}
    >
      <Orbs />
      <header className="pulse-header">
        <Link to="/portal" className="pulse-back" aria-label="Back to mini apps">
          <ArrowLeft size={16} />
        </Link>
        <div className="pulse-brand">
          <div className="pulse-mark" aria-hidden="true"><i /></div>
          <div>
            <b>PULSE</b>
            <span>iRobotX · Music Editor</span>
          </div>
        </div>
        <input
          className="pulse-name"
          aria-label="Project name"
          key={history.present.name}
          defaultValue={history.present.name}
          onBlur={(event) => {
            const name = event.target.value.trim() || "Untitled mix";
            if (name !== history.present.name) commit({ ...history.present, name });
          }}
        />
        <span className="pulse-saved">{saved ? "Saved" : ""}</span>
        <div className="pulse-grow" />
        <label className="pulse-pill pulse-check">
          <input type="checkbox" checked={snap} onChange={(event) => setSnap(event.target.checked)} />
          Snap to beat
        </label>
        <label className="pulse-pill pulse-zoom">
          Zoom
          <input
            type="range"
            min={18}
            max={360}
            step={1}
            value={pxPerSec}
            aria-label="Zoom"
            onChange={(event) => zoomTo(Number(event.target.value))}
          />
        </label>
        <button type="button" className="pulse-import" onClick={() => fileRef.current?.click()}>
          <FolderOpen size={15} />
          <span>Import</span>
        </button>
        <button type="button" className="pulse-icon" aria-label="New project" onClick={() => void newProject()}>
          <Plus size={16} />
        </button>
        <button type="button" className="pulse-icon" aria-label="Keyboard shortcuts" onClick={() => setDialog("keys")}>
          <Keyboard size={16} />
        </button>
        <button type="button" className="pulse-export" disabled={!view.clips.length} onClick={() => setDialog("export")}>
          Export Mix
        </button>
        <div className="pulse-avatar" title={profile.name || profile.email}>
          {initials(profile.name, profile.email)}
        </div>
      </header>
      {boot !== "ready" ? (
        <p className="pulse-gate" role="status">Restoring your mix…</p>
      ) : (
        <>
          <section className="pulse-body" aria-label="Arrangement">
            <div className="pulse-toolbar">
              <strong>Arrangement</strong>
              <span className="pulse-tag">{selectedCount ? `${selectedCount} selected` : "No selection"}</span>
              <span className={snap ? "pulse-tag on" : "pulse-tag"}>{snap ? "Snap · Beat" : "Snap off"}</span>
              <div className="pulse-tools">
                <button type="button" className="pulse-tool" aria-label="Add track" onClick={() => commit(addTrack(view))}><Plus size={13} /> Track</button>
                <button type="button" className="pulse-tool" onClick={split}><Scissors size={13} /> Split</button>
                <button type="button" className="pulse-tool" disabled={!selectedCount} onClick={duplicate}><Copy size={13} /> Duplicate</button>
                <button type="button" className="pulse-tool" disabled={!selectedCount} onClick={removeSelected}><Trash2 size={13} /> Delete</button>
                <button type="button" className="pulse-tool" aria-label="Undo" disabled={!history.past.length} onClick={undo}><Undo2 size={13} /></button>
                <button type="button" className="pulse-tool" aria-label="Redo" disabled={!history.future.length} onClick={redo}><Redo2 size={13} /></button>
              </div>
            </div>
            <Timeline
              project={view}
              assets={assetMap}
              selection={selection}
              snap={snap}
              pxPerSec={pxPerSec}
              playback={playback}
              dropTrack={dropTrack}
              onPxPerSec={setPxPerSec}
              onPreview={setDraft}
              onCommit={(project) => commit(project)}
              onSelect={setSelection}
              onSeek={seek}
              onRemoveTrack={(id) => commit(removeTrack(view, id), selection.filter((clipId) => view.clips.some((clip) => clip.id === clipId && clip.trackId !== id)))}
            />
          </section>
          <Transport
            project={view}
            playing={playing}
            getPlayhead={readPlayhead}
            getLevels={readLevels}
            onPlay={() => void togglePlay()}
            onStop={() => {
              engine().stop();
              playingRef.current = false;
              setPlaying(false);
            }}
            onToggleLoop={() => commit({ ...view, loopOn: !view.loopOn })}
            onLoopBars={(bars) => commit({ ...view, loopOn: true, loop: loopFromPlayhead(view.bpm, playhead(), bars) })}
            onBpm={(value) => {
              const bpm = clampBpm(value);
              if (bpm !== view.bpm) commit({ ...view, bpm });
            }}
          />
        </>
      )}
      <input
        ref={fileRef}
        type="file"
        hidden
        multiple
        accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg,.flac,.aiff,.aif,.webm"
        aria-label="Import audio files"
        onChange={(event) => {
          const files = [...(event.target.files ?? [])];
          event.target.value = "";
          const trackId = live.current.view.tracks[0]?.id ?? null;
          void importFiles(files, trackId, playhead());
        }}
      />
      {toast && <div className="pulse-toast" role="status">{toast}</div>}
      {dragging && (
        <div className="pulse-overlay">
          <div>{dropTrack ? "Drop to place on this track" : "Drop to add a new track"}</div>
        </div>
      )}
      {dialog === "export" && (
        <ExportDialog project={view} bufferFor={bufferFor} onClose={() => setDialog(null)} />
      )}
      {dialog === "keys" && <ShortcutsDialog onClose={() => setDialog(null)} />}
    </div>
  );
}
