import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ChevronDown,
  Copy,
  FolderOpen,
  Keyboard,
  Plus,
  Redo2,
  Scissors,
  Sparkles,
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
  applyProgram,
  armForRecord,
  assignMidi,
  beatLength,
  catchKnob,
  historyReducer,
  inferMusicalKey,
  keyTracks,
  knobReadout,
  initialHistory,
  isMidiClip,
  loopFromPlayhead,
  moveClips,
  newId,
  pasteClips,
  placeClips,
  projectEnd,
  lyriaAsset,
  splitIntoTracks,
  stemTrackName,
  type CloudAsset,
  type StemPlacement,
  removeTrack,
  sanitizeProject,
  setTrack,
  snapTime,
  padTrack,
  splitAt,
  type ClipboardClip,
  type History,
  type KnobCatch,
  MIN_NOTE,
  type MidiControl,
  type MidiNote,
  type MidiTarget,
  type Project,
  type Track,
} from "./model";
import { assetFromBuffer, decodeFile, decodeStored, isAudioFile, type Asset } from "./assets";
import { encodeWav } from "./encode";
import { MixEngine } from "./engine";
import { eventPlayhead, MidiHub, PAD_CHANNEL, padCcSlot, type MidiMessage, type MidiStatus } from "./midi";
import { padSlot } from "./instruments";
import { isSampledInstrument, loadSampleBank, LYRIA_CREDIT, SAMPLE_CREDITS, type SampleBank } from "./sampleBank";
import { bufferFromChannels, channelsOf, loopToBars } from "./loop";
import { clipTitle, decodeBase64, downloadStudioAudio, isOwnedStudioPath, isStemStoragePath, requestStudioClip, studioErrorMessage } from "./lyria";
import { isStemName, requestStemSplit, splitErrorMessage } from "./split";
import GeneratePanel from "./GeneratePanel";
import { realizePerformance, type OpenNote } from "./notes";
import { InstrumentRack } from "./rack";
import { clearStored, loadStored, saveStored } from "./store";
import Timeline from "./Timeline";
import Transport from "./Transport";
import InstrumentStrip from "./InstrumentStrip";
import PianoRoll from "./PianoRoll";
import ExportDialog, { ShortcutsDialog } from "./ExportDialog";
import "./studio.css";

type Held = OpenNote & { trackId: string };
type Taken = MidiNote & { trackId: string };
type RecControl = MidiControl & { trackId: string };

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
  const [knobsOpen, setKnobsOpen] = useState(() => readNumber("pulse-studio-knobs", 0, 0, 1) === 1);
  const [sampleStatus, setSampleStatus] = useState("");
  const [creditsOpen, setCreditsOpen] = useState(false);
  const [generateOpen, setGenerateOpen] = useState(false);
  const [generatePrompt, setGeneratePrompt] = useState("");
  const [generateVocals, setGenerateVocals] = useState(false);
  const [generateLyrics, setGenerateLyrics] = useState("");
  const [generating, setGenerating] = useState(false);
  const [splittingId, setSplittingId] = useState<string | null>(null);
  const [splitStatus, setSplitStatus] = useState("");
  const [splitError, setSplitError] = useState("");
  const [generateStatus, setGenerateStatus] = useState("");
  const [generateError, setGenerateError] = useState("");
  const [pxPerSec, setPxPerSec] = useState(() => readNumber("pulse-studio-zoom", 88, 18, 360));
  const [playing, setPlaying] = useState(false);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [toast, setToast] = useState("");
  const [saved, setSaved] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [dropTrack, setDropTrack] = useState<string | null>(null);
  const [midiStatus, setMidiStatus] = useState<MidiStatus>("idle");
  const [midiName, setMidiName] = useState<string | null>(null);
  const [midiActivity, setMidiActivity] = useState(false);
  const [learning, setLearning] = useState<MidiTarget | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [counting, setCounting] = useState<number | null>(null);
  const [metronome, setMetronome] = useState(() => readNumber("pulse-studio-click", 1, 0, 1) === 1);
  const [rollId, setRollId] = useState<string | null>(null);
  const [knobText, setKnobText] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const engineRef = useRef<MixEngine | null>(null);
  const playingRef = useRef(false);
  const dragDepth = useRef(0);
  const board = useRef<ClipboardClip[]>([]);
  const loaded = useRef(false);
  const actions = useRef<StudioActions | null>(null);
  const hubRef = useRef<MidiHub | null>(null);
  const rackRef = useRef<InstrumentRack | null>(null);
  const recRef = useRef<{ on: boolean; finished: Taken[]; open: Held[]; controls: RecControl[]; sustain: boolean }>({
    on: false,
    finished: [],
    open: [],
    controls: [],
    sustain: false,
  });
  const pickupRef = useRef(new Map<string, KnobCatch>());
  const banksRef = useRef(new Map<string, SampleBank>());
  const knobTimer = useRef(0);
  const clicksRef = useRef(new Set<number>());
  const lastTweak = useRef(0);
  const soundWarned = useRef(false);
  const countTimer = useRef(0);
  const tickRef = useRef(() => {});
  const midiApply = useRef<(message: MidiMessage) => void>(() => {});
  const recordRef = useRef<() => void>(() => {});
  const view = draft ?? history.present;
  const assetMap = useMemo(() => new Map(assets.map((asset) => [asset.id, asset])), [assets]);
  const assetMapRef = useRef(assetMap);
  const live = useRef({ view, selection, snap, pxPerSec, dialog, desktop, boot, activeId });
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
          if (!now) clicksRef.current.clear();
        }
        tickRef.current();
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

  function rack(): InstrumentRack {
    const eng = engine();
    if (!rackRef.current) rackRef.current = new InstrumentRack(eng.ctx, eng.mixInput, bufferFor);
    rackRef.current.setBuffers(bufferFor);
    return rackRef.current;
  }

  function editLive(project: Project) {
    const now = performance.now();
    setDraft(null);
    dispatch((current) => {
      if (now - lastTweak.current < 400) return { ...current, present: project };
      lastTweak.current = now;
      return historyReducer(current, { type: "commit", project });
    });
    setSaved(false);
  }

  function showKnob(text: string) {
    setKnobText(text);
    window.clearTimeout(knobTimer.current);
    knobTimer.current = window.setTimeout(() => setKnobText(""), 1400);
  }

  function destinations(project: Project, note: number, channel: number): Track[] {
    if (channel === PAD_CHANNEL && padSlot(note) != null) {
      const kit = padTrack(project);
      return kit ? [kit] : [];
    }
    return keyTracks(project, activeId);
  }

  function stamp(timeStamp?: number): number {
    const eng = engine();
    return eventPlayhead({
      playheadNow: eng.getPlayhead(),
      performanceNow: performance.now(),
      eventTime: timeStamp ?? performance.now(),
      outputLatency: eng.ctx.outputLatency || 0,
      baseLatency: eng.ctx.baseLatency || 0,
    });
  }

  function expressionTracks(project: Project): Track[] {
    const armed = project.tracks.filter((track) => track.instrument && track.armed);
    if (armed.length) return armed;
    const tracks = keyTracks(project, activeId);
    const kit = padTrack(project);
    if (kit && !tracks.some((track) => track.id === kit.id)) tracks.push(kit);
    return tracks;
  }

  function recordControl(kind: MidiControl["kind"], value: number, timeStamp?: number) {
    if (!recRef.current.on) return;
    const time = stamp(timeStamp);
    for (const track of expressionTracks(live.current.view)) {
      recRef.current.controls.push({ id: newId(), trackId: track.id, time, kind, value });
    }
  }

  function finishRecording() {
    window.clearTimeout(countTimer.current);
    setCounting(null);
    if (!recRef.current.on && !recording) return;
    recRef.current.on = false;
    if (engineRef.current) engineRef.current.keepRunning = () => false;
    setRecording(false);
    const end = playhead();
    if (recRef.current.sustain) {
      for (const track of expressionTracks(live.current.view)) {
        recRef.current.controls.push({ id: newId(), trackId: track.id, time: end, kind: "sustain", value: 0 });
      }
    }
    const groups = new Map<string, { finished: MidiNote[]; open: OpenNote[]; controls: MidiControl[] }>();
    const group = (trackId: string) => {
      const existing = groups.get(trackId);
      if (existing) return existing;
      const created = { finished: [] as MidiNote[], open: [] as OpenNote[], controls: [] as MidiControl[] };
      groups.set(trackId, created);
      return created;
    };
    for (const note of recRef.current.finished) group(note.trackId).finished.push(note);
    for (const note of recRef.current.open) group(note.trackId).open.push(note);
    for (const event of recRef.current.controls) group(event.trackId).controls.push(event);
    recRef.current = { on: false, finished: [], open: [], controls: [], sustain: false };
    clicksRef.current.clear();
    const project = live.current.view;
    const clips = [...groups.entries()].flatMap(([trackId, item]) => {
      const taken = realizePerformance(item.finished, item.open, end, item.controls);
      if (!taken || !project.tracks.some((track) => track.id === trackId && track.instrument)) return [];
      return [{
        id: newId(),
        trackId,
        assetId: "",
        name: "MIDI",
        start: Math.max(0, taken.start),
        offset: 0,
        duration: taken.duration,
        fadeIn: 0,
        fadeOut: 0,
        notes: taken.notes.map((note) => ({ ...note, id: newId() })),
        controls: taken.controls,
      }];
    });
    if (!clips.length) return;
    commit({ ...project, clips: [...project.clips, ...clips] }, clips.map((clip) => clip.id));
  }

  async function toggleRecord() {
    if (recording || counting != null) {
      finishRecording();
      if (engineRef.current?.isPlaying) {
        engineRef.current.pause();
        playingRef.current = false;
        setPlaying(false);
      }
      return;
    }
    const armed = armForRecord(live.current.view, activeId);
    if (!armed) {
      setToast("Add a track before recording.");
      return;
    }
    if (armed.project !== live.current.view) {
      commit(armed.project);
      setActiveId(armed.trackId);
      const name = armed.project.tracks.find((track) => track.id === armed.trackId)?.name ?? "the instrument";
      setToast(`Recording ${name}.`);
    }
    const eng = engine();
    await eng.ctx.resume();
    const beat = beatLength(live.current.view.bpm);
    setCounting(4);
    if (metronome) {
      for (let index = 0; index < 4; index++) eng.click(eng.ctx.currentTime + index * beat, index === 0);
    }
    window.clearTimeout(countTimer.current);
    countTimer.current = window.setTimeout(() => {
      void (async () => {
        setCounting(null);
        clicksRef.current.clear();
        if (!eng.isPlaying) {
          playback.current.follow = true;
          eng.keepRunning = () => true;
          await eng.play(live.current.view, bufferFor);
          playingRef.current = true;
          setPlaying(true);
        }
        recRef.current = { on: true, finished: [], open: [], controls: [], sustain: false };
        eng.keepRunning = () => recRef.current.on;
        setRecording(true);
      })();
    }, beat * 4 * 1000);
  }

  function strike(note: number, velocity: number, channel: number, down: boolean, timeStamp?: number) {
    const project = live.current.view;
    const targets = destinations(project, note, channel);
    const at = stamp(timeStamp);
    if (down) {
      for (const track of targets) rack().noteOn(track, note, velocity);
      if (!recRef.current.on) return;
      for (const track of targets) {
        const previous = recRef.current.open.find((item) => item.trackId === track.id && item.pitch === note);
        if (previous) {
          recRef.current.finished.push({
            id: newId(),
            trackId: track.id,
            pitch: previous.pitch,
            velocity: previous.velocity,
            start: previous.start,
            duration: Math.max(MIN_NOTE, at - previous.start),
          });
        }
        recRef.current.open = recRef.current.open.filter((item) => item.trackId !== track.id || item.pitch !== note);
        recRef.current.open.push({ trackId: track.id, pitch: note, velocity, start: at });
      }
      return;
    }
    for (const track of targets) rack().noteOff(track, note);
    if (!recRef.current.on) return;
    recRef.current.open = recRef.current.open.filter((item) => {
      if (item.pitch !== note || !targets.some((track) => track.id === item.trackId)) return true;
      recRef.current.finished.push({
        id: newId(),
        trackId: item.trackId,
        pitch: item.pitch,
        velocity: item.velocity,
        start: item.start,
        duration: Math.max(MIN_NOTE, at - item.start),
      });
      return false;
    });
  }

  function applyMidi(message: MidiMessage) {
    const project = live.current.view;
    const eng = engine();
    if (eng.ctx.state === "suspended") {
      void eng.ctx.resume();
      if (!soundWarned.current) {
        soundWarned.current = true;
        setToast("Click the studio once so the browser can play sound.");
      }
    }
    if (message.type === "bend") {
      rack().setBend(message.value);
      recordControl("bend", message.value, message.timeStamp);
      return;
    }
    if (message.type === "pressure") {
      rack().setPressure(message.value);
      recordControl("pressure", message.value, message.timeStamp);
      return;
    }
    if (message.type === "program") {
      const next = applyProgram(project, activeId, message.program);
      if (!next.changed) return;
      commit(next.project);
      const track = next.project.tracks.find((item) => item.id === activeId);
      if (track?.instrument) showKnob(`${track.name} sound ${track.instrument}`);
      return;
    }
    if (message.type === "cc") {
      if (message.cc === 64) {
        const down = message.value >= 0.5;
        rack().sustain(down);
        recRef.current.sustain = down;
        recordControl("sustain", message.value, message.timeStamp);
        return;
      }
      const slot = message.channel === PAD_CHANNEL ? padCcSlot(message.cc) : null;
      if (slot != null) {
        strike(36 + slot, Math.max(0.05, message.value), PAD_CHANNEL, message.value > 0, message.timeStamp);
        return;
      }
      if (message.cc === 1 && !learning && project.midiMap[1] == null) {
        rack().setMod(message.value);
        recordControl("mod", message.value, message.timeStamp);
        return;
      }
      if (learning) {
        if (message.channel === PAD_CHANNEL) return;
        commit({ ...project, midiMap: assignMidi(project.midiMap, message.cc, learning) });
        setLearning(null);
        pickupRef.current.clear();
        setToast(`Knob CC ${message.cc} controls ${learning}. Move it onto the current value.`);
        return;
      }
      const target = project.midiMap[message.cc];
      const track = (project.tracks.find((item) => item.id === activeId) ?? keyTracks(project, activeId)[0]) || null;
      if (!target || !track) return;
      const current = target === "pan" ? (track.pan + 1) / 2 : track[target];
      const key = `${message.cc}:${track.id}:${target}`;
      const caught = catchKnob(pickupRef.current.get(key), current, message.value);
      pickupRef.current.set(key, caught.state);
      if (!caught.apply) return;
      const patch = target === "pan" ? { pan: message.value * 2 - 1 } : { [target]: message.value };
      editLive(setTrack(project, track.id, patch));
      showKnob(knobReadout(track.name, target, target === "pan" ? message.value * 2 - 1 : message.value));
      return;
    }
    if (message.type === "noteon") strike(message.note, message.velocity, message.channel, true, message.timeStamp);
    if (message.type === "noteoff") strike(message.note, 0, message.channel, false, message.timeStamp);
  }

  function scheduleClicks() {
    const eng = engineRef.current;
    if (!eng?.isPlaying || !metronome) return;
    const beat = beatLength(live.current.view.bpm);
    const position = eng.getPlayhead();
    const first = Math.ceil((position + 0.02) / beat);
    for (let step = 0; step < 2; step++) {
      const index = first + step;
      if (clicksRef.current.has(index)) continue;
      const when = eng.ctx.currentTime + (index * beat - position);
      if (when < eng.ctx.currentTime) continue;
      eng.click(when, index % 4 === 0);
      clicksRef.current.add(index);
    }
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

  async function loadPad(index: number, file: File) {
    const project = live.current.view;
    const track = padTrack(project) ?? project.tracks.find((item) => item.id === activeId) ?? project.tracks[0];
    if (!track) return;
    try {
      const asset = await decodeFile(file, engine().ctx);
      setAssets((current) => [...current, asset]);
      const pads = [...track.pads];
      pads[index] = asset.id;
      commit(setTrack(live.current.view, track.id, { pads, instrument: track.instrument ?? "sampler" }));
      setToast(`Pad ${index + 1} uses ${asset.name}.`);
    } catch {
      setToast("Couldn't decode that sample.");
    }
  }

  useLayoutEffect(() => {
    assetMapRef.current = assetMap;
    live.current = { view, selection, snap, pxPerSec, dialog, desktop, boot, activeId };
    playback.current.playing = playing;
    playback.current.pxPerSec = pxPerSec;
    playback.current.getPlayhead = readPlayhead;
    actions.current = { togglePlay, undo, redo, split, copy, paste, duplicate, removeSelected, nudge, commit, seek };
    tickRef.current = scheduleClicks;
    midiApply.current = applyMidi;
    recordRef.current = () => void toggleRecord();
    if (boot === "ready") rack().sync(view);
  });

  useEffect(() => {
    const hub = new MidiHub();
    hubRef.current = hub;
    hub.onChange = () => {
      setMidiStatus(hub.status);
      setMidiName(hub.deviceName);
      setMidiActivity(hub.activity);
    };
    hub.onMessage = (message) => midiApply.current(message);
    void hub.request();
    return () => {
      hub.close();
      window.clearTimeout(countTimer.current);
      rackRef.current?.silence();
    };
  }, []);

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
        for (const cloud of project.cloudAssets) {
          if (cancel || ids.has(cloud.id) || !project.clips.some((clip) => clip.assetId === cloud.id)) continue;
          if (!isOwnedStudioPath(profile.uid, cloud.storagePath)) continue;
          try {
            const data = await downloadStudioAudio(cloud.storagePath);
            const decodedBuffer = await ctx.decodeAudioData(data.slice(0));
            if (cloud.type === "audio/wav") {
              decoded.push(assetFromBuffer(cloud.id, cloud.name, "audio/wav", decodedBuffer, data));
            } else {
              const looped = loopToBars(channelsOf(decodedBuffer), decodedBuffer.sampleRate, cloud.loopBpm);
              if (!looped.channels[0]?.length) continue;
              const buffer = bufferFromChannels(ctx, looped.channels, looped.sampleRate);
              const wav = await encodeWav(looped.channels, looped.sampleRate).arrayBuffer();
              decoded.push(assetFromBuffer(cloud.id, cloud.name, "audio/wav", buffer, wav));
            }
            ids.add(cloud.id);
          } catch {
            /* Leave the clip out when Storage cannot be read. */
          }
        }
        if (cancel) return;
        project.clips = project.clips.filter((clip) => isMidiClip(clip) || ids.has(clip.assetId));
        dispatch({ past: [], present: project, future: [] });
        const kit = project.tracks.find((track) => track.instrument === "drums") ?? project.tracks.find((track) => track.instrument);
        setActiveId(kit?.id ?? project.tracks[0]?.id ?? null);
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
  }, [desktop, profile.uid]);

  useEffect(() => {
    if (boot !== "ready") return;
    engineRef.current?.sync(view, bufferFor);
  }, [view, assets, boot]);

  useEffect(() => {
    if (boot !== "ready") return;
    const ids = view.tracks.map((track) => track.instrument).filter((id): id is NonNullable<typeof id> => isSampledInstrument(id));
    const unique = [...new Set(ids)];
    let cancel = false;
    for (const id of unique) {
      if (banksRef.current.has(id)) continue;
      const label = SAMPLE_CREDITS.find((item) => item.id === id)?.label ?? "instrument";
      setSampleStatus(`Loading ${label}…`);
      void loadSampleBank(engine().ctx, id)
        .then((bank) => {
          if (cancel) return;
          banksRef.current.set(id, bank);
          const lookup = (key: string) => banksRef.current.get(key);
          engineRef.current?.setSampleBanks(lookup);
          rack().setBanks(banksRef.current);
          if (unique.every((item) => banksRef.current.has(item))) setSampleStatus("");
          if (engineRef.current?.isPlaying) void engineRef.current.play(live.current.view, bufferFor);
        })
        .catch(() => {
          if (!cancel) setSampleStatus("");
        });
    }
    if (unique.every((item) => banksRef.current.has(item))) setSampleStatus("");
    return () => {
      cancel = true;
    };
    // The loader only writes refs. rack() is a fresh closure each render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [boot, view.tracks]);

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
      localStorage.setItem("pulse-studio-knobs", knobsOpen ? "1" : "0");
      localStorage.setItem("pulse-studio-click", metronome ? "1" : "0");
    } catch {
      /* Ignore storage failures. */
    }
  }, [snap, pxPerSec, knobsOpen, metronome]);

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
      if (!meta && key === "r" && !event.repeat) {
        event.preventDefault();
        recordRef.current();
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

  async function generateClip() {
    const prompt = generatePrompt.trim();
    if (prompt.length < 3 || generating) return;
    const source = live.current.view;
    setGenerating(true);
    setGenerateError("");
    setGenerateStatus("Writing the clip…");
    try {
      const result = await requestStudioClip({
        prompt,
        vocals: generateVocals,
        lyrics: generateVocals ? generateLyrics : "",
        bpm: source.bpm,
        key: inferMusicalKey(source),
      });
      setGenerateStatus("Fitting it to the bar…");
      const ctx = engine().ctx;
      const decodedBuffer = await ctx.decodeAudioData(decodeBase64(result.audioBase64).slice(0));
      const looped = loopToBars(channelsOf(decodedBuffer), decodedBuffer.sampleRate, source.bpm);
      if (!looped.channels[0]?.length) throw new Error("empty-clip");
      const buffer = bufferFromChannels(ctx, looped.channels, looped.sampleRate);
      const wav = await encodeWav(looped.channels, looped.sampleRate).arrayBuffer();
      const name = clipTitle(prompt);
      const asset = assetFromBuffer(result.assetId, name, "audio/wav", buffer, wav);
      setAssets((current) => [...current.filter((item) => item.id !== asset.id), asset]);
      const current = live.current.view;
      const trackId = current.tracks.some((track) => track.id === live.current.activeId) ? live.current.activeId : null;
      const placed = placeClips(
        {
          ...current,
          cloudAssets: [
            ...current.cloudAssets.filter((item) => item.id !== result.assetId),
            {
              id: result.assetId,
              name,
              type: result.contentType || "audio/mpeg",
              storagePath: result.storagePath,
              loopBpm: source.bpm,
            },
          ],
        },
        [{ assetId: asset.id, name, duration: buffer.duration }],
        trackId,
        snapTime(playhead(), current.bpm, live.current.snap),
        trackId == null,
      );
      commit(placed.project, placed.ids);
      const landed = placed.project.clips.find((clip) => clip.id === placed.ids[0]);
      if (landed) setActiveId(landed.trackId);
      setToast(looped.bars > 0 ? `Added a ${looped.bars}-bar clip.` : "Added the generated clip.");
      setGenerateStatus("");
    } catch (error) {
      setGenerateStatus("");
      setGenerateError(
        error instanceof Error && error.message === "empty-clip"
          ? "The clip came back empty. Try again."
          : studioErrorMessage(error),
      );
    } finally {
      setGenerating(false);
    }
  }

  async function splitGenerated(clipId: string) {
    if (splittingId) return;
    const source = live.current.view;
    const clip = source.clips.find((item) => item.id === clipId);
    const cloud = clip ? lyriaAsset(source, clip) : null;
    if (!clip || !cloud) return;
    setSplittingId(clip.id);
    setSplitError("");
    setSplitStatus("Splitting into drums, bass, vocals, guitar, piano, and other. A split takes a few minutes, longer if the server is waking up.");
    try {
      const result = await requestStemSplit(cloud.id);
      setSplitStatus("Loading the six stems…");
      const ctx = engine().ctx;
      const made: Asset[] = [];
      const clouds: CloudAsset[] = [];
      const placements: StemPlacement[] = [];
      for (const stem of result.stems) {
        if (!isStemStoragePath(stem.storagePath) || !isOwnedStudioPath(profile.uid, stem.storagePath) || !isStemName(stem.name)) {
          throw new Error("unexpected-stem");
        }
        const data = await downloadStudioAudio(stem.storagePath);
        const decoded = await ctx.decodeAudioData(data.slice(0));
        const id = newId();
        const name = stemTrackName(stem.name);
        made.push(assetFromBuffer(id, name, "audio/wav", decoded, data));
        clouds.push({ id, name, type: "audio/wav", storagePath: stem.storagePath, loopBpm: cloud.loopBpm });
        placements.push({ stem: stem.name, assetId: id, duration: decoded.duration });
      }
      setAssets((current) => [...current, ...made]);
      const placed = splitIntoTracks(
        { ...live.current.view, cloudAssets: [...live.current.view.cloudAssets, ...clouds] },
        clip.id,
        placements,
      );
      if (!placed) throw new Error("align");
      commit(placed, [clip.id]);
      setToast("Split into six tracks. The original clip is muted.");
      setSplitStatus("");
    } catch (error) {
      setSplitStatus("");
      setSplitError(
        error instanceof Error && (error.message === "unexpected-stem" || error.message === "align")
          ? "The stems came back in a form the studio couldn't place. Try again."
          : splitErrorMessage(error),
      );
    } finally {
      setSplittingId(null);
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
      onPointerDown={() => {
        const ctx = engine().ctx;
        if (ctx.state !== "running") void ctx.resume();
      }}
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
        <button type="button" className={`pulse-midi-chip ${midiStatus}`} onClick={() => void hubRef.current?.request()}>
          <i className={midiActivity ? "led on" : "led"} />
          {midiStatus === "connected"
            ? `${midiName ?? "MIDI"} connected`
            : midiStatus === "unsupported"
              ? "Web MIDI unavailable"
              : midiStatus === "denied"
                ? "MIDI permission blocked"
                : "Connect MIDI"}
        </button>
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
              {sampleStatus && <span className="pulse-tag on">{sampleStatus}</span>}
              <button type="button" className="pulse-tool" onClick={() => setCreditsOpen(true)}>Credits</button>
              <button
                type="button"
                className={generateOpen ? "pulse-tool on" : "pulse-tool"}
                aria-expanded={generateOpen}
                aria-controls="pulse-generate"
                onClick={() => setGenerateOpen((open) => !open)}
              >
                <Sparkles size={13} /> Generate
              </button>
              <button
                type="button"
                className={knobsOpen ? "pulse-fold on" : "pulse-fold"}
                aria-expanded={knobsOpen}
                aria-controls="pulse-knobs"
                onClick={() => setKnobsOpen((open) => !open)}
              >
                Knobs & pads
                <ChevronDown size={14} />
              </button>
              <div className="pulse-tools">
                <button type="button" className="pulse-tool" aria-label="Add track" onClick={() => {
                  const next = addTrack(view, undefined, midiStatus === "connected" ? "keys" : null);
                  commit(next);
                  setActiveId(next.tracks[next.tracks.length - 1]?.id ?? null);
                }}><Plus size={13} /> Track</button>
                <button type="button" className="pulse-tool" onClick={split}><Scissors size={13} /> Split</button>
                <button type="button" className="pulse-tool" disabled={!selectedCount} onClick={duplicate}><Copy size={13} /> Duplicate</button>
                <button type="button" className="pulse-tool" disabled={!selectedCount} onClick={removeSelected}><Trash2 size={13} /> Delete</button>
                <button type="button" className="pulse-tool" aria-label="Undo" disabled={!history.past.length} onClick={undo}><Undo2 size={13} /></button>
                <button type="button" className="pulse-tool" aria-label="Redo" disabled={!history.future.length} onClick={redo}><Redo2 size={13} /></button>
              </div>
            </div>
            {(splitStatus || splitError) && (
              <div className="pulse-split-banner" role="status">
                {splitStatus && <div className="pulse-split-bar" />}
                {splitStatus && <p className="status">{splitStatus}</p>}
                {splitError && <p className="error" role="alert">{splitError}</p>}
              </div>
            )}
            {generateOpen && (
              <GeneratePanel
                prompt={generatePrompt}
                vocals={generateVocals}
                lyrics={generateLyrics}
                bpm={view.bpm}
                musicalKey={inferMusicalKey(view)}
                trackName={view.tracks.find((track) => track.id === activeId)?.name ?? null}
                busy={generating}
                status={generateStatus}
                error={generateError}
                onPrompt={setGeneratePrompt}
                onVocals={setGenerateVocals}
                onLyrics={setGenerateLyrics}
                onSubmit={() => void generateClip()}
              />
            )}
            {knobsOpen && <InstrumentStrip
              track={view.tracks.find((track) => track.id === activeId) ?? view.tracks.find((track) => track.instrument) ?? view.tracks[0] ?? null}
              padsTrack={padTrack(view)}
              learning={learning}
              onLearn={(target) => setLearning((current) => (current === target ? null : target))}
              onPadFile={(index, file) => void loadPad(index, file)}
              onClearPad={(index) => {
                const track = padTrack(view) ?? view.tracks.find((item) => item.id === activeId) ?? view.tracks[0];
                if (!track) return;
                const pads = [...track.pads];
                pads[index] = null;
                commit(setTrack(view, track.id, { pads }));
              }}
            />}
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
              activeTrackId={activeId}
              onActive={setActiveId}
              onEditMidi={setRollId}
              onNotice={setToast}
              splittingId={splittingId}
              onSplit={(clipId) => void splitGenerated(clipId)}
            />
          </section>
          <Transport
            project={view}
            playing={playing}
            getPlayhead={readPlayhead}
            getLevels={readLevels}
            onPlay={() => void togglePlay()}
            onStop={() => {
              finishRecording();
              engine().stop();
              playingRef.current = false;
              setPlaying(false);
            }}
            recording={recording}
            counting={counting}
            metronome={metronome}
            onRecord={() => void toggleRecord()}
            onMetronome={() => setMetronome((value) => !value)}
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
      {knobText && <div className="pulse-knob-readout" role="status">{knobText}</div>}
      {dragging && (
        <div className="pulse-overlay">
          <div>{dropTrack ? "Drop to place on this track" : "Drop to add a new track"}</div>
        </div>
      )}
      {dialog === "export" && (
        <ExportDialog
          project={view}
          bufferFor={bufferFor}
          bankFor={(id) => banksRef.current.get(id)}
          prepare={async () => {
            const ids = [...new Set(view.tracks.map((track) => track.instrument).filter((id): id is NonNullable<typeof id> => isSampledInstrument(id)))];
            for (const id of ids) {
              if (!banksRef.current.has(id)) banksRef.current.set(id, await loadSampleBank(engine().ctx, id));
            }
            const lookup = (key: string) => banksRef.current.get(key);
            engineRef.current?.setSampleBanks(lookup);
            rack().setBanks(banksRef.current);
          }}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === "keys" && <ShortcutsDialog onClose={() => setDialog(null)} />}
      {creditsOpen && <CreditsDialog onClose={() => setCreditsOpen(false)} />}
      {(() => {
        const clip = view.clips.find((item) => item.id === rollId && isMidiClip(item));
        return clip ? (
          <PianoRoll
            clip={clip}
            bpm={view.bpm}
            onChange={(notes) => editLive({ ...view, clips: view.clips.map((item) => (item.id === clip.id ? { ...item, notes } : item)) })}
            onClose={() => setRollId(null)}
          />
        ) : null;
      })()}
    </div>
  );
}

function CreditsDialog({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog className="pulse-dialog" ref={ref} aria-labelledby="pulse-credits-title" onCancel={onClose}>
      <div className="pulse-credits-body">
      <h2 id="pulse-credits-title">Sound credits</h2>
      <p>Sampled instruments are stored with Pulse Studio. The synth sounds are generated in the browser.</p>
      <ul className="pulse-credits">
        {SAMPLE_CREDITS.map((item) => (
          <li key={item.id}>
            <b>{item.label}</b> — {item.source}. {item.license}. {item.credit}
          </li>
        ))}
        <li>
          <b>{LYRIA_CREDIT.label}</b> — {LYRIA_CREDIT.credit}
        </li>
      </ul>
      <button type="button" onClick={onClose}>Close</button>
      </div>
    </dialog>
  );
}
