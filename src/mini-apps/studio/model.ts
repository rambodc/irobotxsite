/** Project model and pure edit operations for Pulse Studio.
 *  Time is seconds. Audio buffers live outside the project so undo stays cheap.
 */

export const MIN_CLIP = 0.05;

/** Crop notes when a clip is trimmed. `shift` is the amount removed from the start. */
export function cropNotes(notes: MidiNote[], shift: number, duration: number): MidiNote[] {
  const cropped: MidiNote[] = [];
  for (const note of notes) {
    const start = note.start - shift;
    const end = start + note.duration;
    if (end <= 0.02 || start >= duration - 0.005) continue;
    const nextStart = Math.max(0, start);
    const nextEnd = Math.min(duration, end);
    if (nextEnd - nextStart < 0.02) continue;
    cropped.push({ ...note, start: nextStart, duration: nextEnd - nextStart });
  }
  return cropped;
}

export function splitNotes(notes: MidiNote[], at: number): { left: MidiNote[]; right: MidiNote[] } {
  const left: MidiNote[] = [];
  const right: MidiNote[] = [];
  for (const note of notes) {
    const end = note.start + note.duration;
    if (end <= at + 0.005) left.push({ ...note });
    else if (note.start >= at - 0.005) right.push({ ...note, id: newId(), start: Math.max(0, note.start - at) });
    else {
      left.push({ ...note, duration: at - note.start });
      right.push({ ...note, id: newId(), start: 0, duration: end - at });
    }
  }
  return { left, right };
}

export function cloneNotes(notes: MidiNote[] | undefined): MidiNote[] | undefined {
  return notes?.map((note) => ({ ...note, id: newId() }));
}

export function cloneControls(controls: MidiControl[] | undefined): MidiControl[] | undefined {
  return controls?.map((event) => ({ ...event, id: newId() }));
}

export function splitControls(controls: MidiControl[] | undefined, at: number): { left?: MidiControl[]; right?: MidiControl[] } {
  if (!controls?.length) return {};
  return {
    left: controls.filter((event) => event.time < at).map((event) => ({ ...event })),
    right: controls.filter((event) => event.time >= at).map((event) => ({ ...event, id: newId(), time: event.time - at })),
  };
}

export function cropControls(controls: MidiControl[] | undefined, shift: number, duration: number): MidiControl[] | undefined {
  if (!controls?.length) return controls;
  return controls
    .map((event) => ({ ...event, time: event.time - shift }))
    .filter((event) => event.time >= -0.0001 && event.time <= duration + 0.0001)
    .map((event) => ({ ...event, time: Math.max(0, event.time) }));
}
export const BEATS_PER_BAR = 4;
export const MIN_BPM = 40;
export const MAX_BPM = 300;

export type InstrumentId =
  | "keys"
  | "bass"
  | "pad"
  | "lead"
  | "drums"
  | "sampler"
  | "piano"
  | "rhodes"
  | "guitar"
  | "organ"
  | "mallets"
  | "bells"
  | "strings"
  | "brass"
  | "kit-room";

export const INSTRUMENT_GROUPS: { label: string; items: { id: InstrumentId; label: string }[] }[] = [
  { label: "Piano", items: [{ id: "piano", label: "Grand piano" }] },
  {
    label: "Keys",
    items: [
      { id: "rhodes", label: "Electric piano" },
      { id: "organ", label: "Organ" },
      { id: "guitar", label: "Electric guitar" },
      { id: "mallets", label: "Marimba" },
      { id: "bells", label: "Tubular bells" },
      { id: "keys", label: "Synth keys" },
    ],
  },
  {
    label: "Strings",
    items: [
      { id: "strings", label: "String ensemble" },
      { id: "brass", label: "Trumpet" },
    ],
  },
  {
    label: "Synth",
    items: [
      { id: "bass", label: "Bass" },
      { id: "pad", label: "Warm pad" },
      { id: "lead", label: "Synth lead" },
    ],
  },
  {
    label: "Drums",
    items: [
      { id: "drums", label: "Drum kit" },
      { id: "kit-room", label: "Room kit" },
    ],
  },
  { label: "Samples", items: [{ id: "sampler", label: "Pad samples" }] },
];

export const INSTRUMENTS: { id: InstrumentId; label: string }[] = INSTRUMENT_GROUPS.flatMap((group) => group.items);

export type MidiTarget = "volume" | "pan" | "cutoff" | "resonance" | "attack" | "release" | "tone" | "drive";

export const MIDI_TARGETS: { id: MidiTarget; label: string }[] = [
  { id: "volume", label: "Volume" },
  { id: "pan", label: "Pan" },
  { id: "cutoff", label: "Cutoff" },
  { id: "resonance", label: "Resonance" },
  { id: "attack", label: "Attack" },
  { id: "release", label: "Release" },
  { id: "tone", label: "Tone" },
  { id: "drive", label: "Drive" },
];

/** MPK Mini knobs ship as CC 70–77. Learn mode can replace any of these. */
export const DEFAULT_MIDI_MAP: Record<number, MidiTarget> = {
  70: "volume",
  71: "pan",
  72: "cutoff",
  73: "resonance",
  74: "attack",
  75: "release",
  76: "tone",
  77: "drive",
};

export interface MidiNote {
  id: string;
  pitch: number;
  /** Seconds from the start of the clip. */
  start: number;
  duration: number;
  /** 0–1. */
  velocity: number;
}

export type MidiControlKind = "sustain" | "bend" | "mod" | "pressure";

/** Controller moves stored on a MIDI clip, timed from the clip start. */
export interface MidiControl {
  id: string;
  time: number;
  kind: MidiControlKind;
  value: number;
}

/** Pad taps shorter than this are kept and extended so the hit still speaks. */
export const MIN_NOTE = 0.03;

/** Key-up time, extended to the next pedal-up when CC64 is down. */
export function soundingDuration(note: Pick<MidiNote, "start" | "duration">, controls: MidiControl[] | undefined): number {
  const keyUp = note.start + note.duration;
  let down = false;
  const pedals = (controls ?? []).filter((event) => event.kind === "sustain").sort((a, b) => a.time - b.time);
  for (const event of pedals) {
    if (event.time <= keyUp + 0.0005) down = event.value >= 0.5;
    else if (down) return Math.max(MIN_NOTE, event.time - note.start);
  }
  return Math.max(MIN_NOTE, note.duration);
}

export interface Track {
  id: string;
  name: string;
  color: string;
  mute: boolean;
  solo: boolean;
  /** Linear fader, 0–1. Audible gain is tapered in the mixer. */
  volume: number;
  /** -1 left, 1 right. */
  pan: number;
  /** Null keeps the track as an audio track. */
  instrument: InstrumentId | null;
  armed: boolean;
  cutoff: number;
  resonance: number;
  attack: number;
  release: number;
  tone: number;
  drive: number;
  /** Eight pad slots, asset ids, used when the instrument is the sampler. */
  pads: (string | null)[];
}

export interface Clip {
  id: string;
  trackId: string;
  assetId: string;
  name: string;
  start: number;
  offset: number;
  duration: number;
  fadeIn: number;
  fadeOut: number;
  /** The clip stays on the timeline and is left out of the mix. */
  muted?: boolean;
  /** Present on MIDI clips. Audio clips omit it. */
  notes?: MidiNote[];
  /** Sustain, bend, mod wheel, and aftertouch for this clip. */
  controls?: MidiControl[];
}

export interface LoopRegion {
  start: number;
  end: number;
}

/** Generated audio stored for this user. The bytes also live in the local project when they have been decoded. */
export interface CloudAsset {
  id: string;
  name: string;
  type: string;
  storagePath: string;
  /** Tempo used to trim the clip onto a whole number of bars. */
  loopBpm: number;
}

export interface Project {
  name: string;
  bpm: number;
  tracks: Track[];
  clips: Clip[];
  loop: LoopRegion;
  loopOn: boolean;
  midiMap: Record<number, MidiTarget>;
  /** Set once named tracks have been given their built-in sounds. */
  instrumentsReady: boolean;
  /** Bumped when named tracks need another repair pass. */
  soundRevision: number;
  /** Lyria clips that can be fetched again from Storage. */
  cloudAssets: CloudAsset[];
}

export interface History {
  past: Project[];
  present: Project;
  future: Project[];
}

export type HistoryAction =
  | { type: "commit"; project: Project }
  | { type: "undo" }
  | { type: "redo" }
  | { type: "load"; project: Project };

const PALETTE = ["#ff2fd2", "#25e8ff", "#8b5cff", "#b6ff3b", "#ffb03b", "#7aa2ff"];
const UID = "[A-Za-z0-9]{8,128}";
const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

/** Demucs htdemucs_6s, in the order the arrangement lays them out. */
export const STEM_NAMES = ["drums", "bass", "vocals", "guitar", "piano", "other"] as const;
export type StemName = (typeof STEM_NAMES)[number];

export function stemTrackName(stem: StemName): string {
  return stem.slice(0, 1).toUpperCase() + stem.slice(1);
}

export function isLyriaStoragePath(path: string): boolean {
  return new RegExp(`^users/${UID}/studio/${UUID}\\.(mp3|wav)$`).test(path);
}

export function isStemStoragePath(path: string): boolean {
  return new RegExp(`^users/${UID}/studio/stems/${UUID}/(?:${STEM_NAMES.join("|")})\\.wav$`).test(path);
}

export function isOwnedStudioPath(uid: string, path: string): boolean {
  const escaped = uid.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  if (!new RegExp(`^users/${escaped}/`).test(path)) return false;
  return isLyriaStoragePath(path) || isStemStoragePath(path);
}

/** The cloud object for a Lyria clip. Uploads and stem tracks are not included. */
export function lyriaAsset(project: Project, clip: Clip): CloudAsset | null {
  if (isMidiClip(clip)) return null;
  const asset = project.cloudAssets.find((item) => item.id === clip.assetId);
  if (!asset || !isLyriaStoragePath(asset.storagePath)) return null;
  return asset;
}
const NAMES = ["Vocals", "Drums", "Bass", "Synth Lead", "Perc", "Music"];
const DEFAULT_INSTRUMENTS: (InstrumentId | null)[] = [null, "drums", "bass", "lead"];

export function newId(): string {
  return crypto.randomUUID();
}

export function clampBpm(value: number): number {
  if (!Number.isFinite(value)) return 124;
  return Math.min(MAX_BPM, Math.max(MIN_BPM, value));
}

export function beatLength(bpm: number): number {
  return 60 / clampBpm(bpm);
}

export function barLength(bpm: number): number {
  return beatLength(bpm) * BEATS_PER_BAR;
}

export function createProject(): Project {
  return {
    name: "Untitled mix",
    bpm: 124,
    tracks: NAMES.slice(0, 4).map((name, index) => makeTrack(name, index, DEFAULT_INSTRUMENTS[index] ?? null)),
    clips: [],
    loop: { start: 0, end: barLength(124) * 8 },
    loopOn: false,
    midiMap: { ...DEFAULT_MIDI_MAP },
    instrumentsReady: true,
    soundRevision: 2,
    cloudAssets: [],
  };
}

/** Built-in sound for the tracks a new studio creates, matched by name. */
export function inferInstrument(name: string): InstrumentId | null {
  const normalized = name.trim().toLowerCase();
  if (normalized === "drums" || normalized === "drum kit" || normalized === "kit") return "drums";
  if (normalized === "bass" || normalized === "bassline") return "bass";
  if (normalized === "synth lead" || normalized === "lead" || normalized === "synth") return "lead";
  if (normalized === "keys" || normalized === "piano") return "keys";
  if (normalized === "pad" || normalized === "pads") return "pad";
  return null;
}

export const PROGRAM_PRESETS: InstrumentId[] = ["keys", "bass", "pad", "lead", "drums", "sampler", "keys", "bass"];

/** MPK Mini pads in Prog Change mode send 0–7 (bank A) and 8–15 (bank B). */
export function presetFromProgram(program: number): InstrumentId {
  const index = ((Math.trunc(program) % 8) + 8) % 8;
  return PROGRAM_PRESETS[index];
}

export function isMidiClip(clip: Clip): boolean {
  return Array.isArray(clip.notes);
}

function emptyPads(): (string | null)[] {
  return [null, null, null, null, null, null, null, null];
}

function makeTrack(name: string, index: number, instrument: InstrumentId | null = null): Track {
  return {
    id: newId(),
    name,
    color: PALETTE[index % PALETTE.length],
    mute: false,
    solo: false,
    volume: 0.8,
    pan: 0,
    instrument,
    armed: false,
    cutoff: 0.72,
    resonance: 0.16,
    attack: instrument === "pad" ? 0.45 : 0.08,
    release: instrument === "pad" ? 0.62 : 0.28,
    tone: 0.55,
    drive: 0.12,
    pads: emptyPads(),
  };
}

export function projectEnd(project: Project): number {
  return project.clips.reduce((max, clip) => Math.max(max, clip.start + clip.duration), 0);
}

export function isAudible(track: Track, tracks: Track[]): boolean {
  if (track.mute) return false;
  const soloed = tracks.some((item) => item.solo);
  return !soloed || track.solo;
}

/** Mild fader law. The default position, 0.8, is unity gain. */
export function volumeGain(volume: number): number {
  const value = Math.min(1, Math.max(0, volume));
  const curve = Math.pow(value, 1.35);
  return curve / Math.pow(0.8, 1.35);
}

export function volumeDb(volume: number): string {
  const gain = volumeGain(volume);
  if (gain < 0.001) return "-inf";
  return `${(20 * Math.log10(gain)).toFixed(1)} dB`;
}

export function snapTime(time: number, bpm: number, enabled: boolean): number {
  const safe = Math.max(0, time);
  if (!enabled) return safe;
  const beat = beatLength(bpm);
  const steps = Math.round(safe / beat);
  return Math.round(steps * beat * 10000) / 10000;
}

export function formatClock(seconds: number): { clock: string; frac: string } {
  const safe = Math.max(0, seconds);
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  const ms = Math.floor((safe - Math.floor(safe)) * 1000);
  return {
    clock: `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`,
    frac: `.${String(ms).padStart(3, "0")}`,
  };
}

export function formatBars(seconds: number, bpm: number): string {
  const beat = beatLength(bpm);
  const bar = beat * BEATS_PER_BAR;
  const safe = Math.max(0, seconds);
  const barIndex = Math.floor(safe / bar) + 1;
  const beatIndex = Math.floor((safe % bar) / beat) + 1;
  const sub = Math.floor(((safe % beat) / beat) * 4) + 1;
  return `${String(barIndex).padStart(3, "0")}.${beatIndex}.${sub}`;
}

const MAJOR_PROFILE = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR_PROFILE = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
const PITCH_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

function pearson(left: number[], right: number[]): number {
  const count = left.length;
  let sumLeft = 0;
  let sumRight = 0;
  for (let index = 0; index < count; index++) {
    sumLeft += left[index];
    sumRight += right[index];
  }
  const meanLeft = sumLeft / count;
  const meanRight = sumRight / count;
  let product = 0;
  let leftSquare = 0;
  let rightSquare = 0;
  for (let index = 0; index < count; index++) {
    const leftDelta = left[index] - meanLeft;
    const rightDelta = right[index] - meanRight;
    product += leftDelta * rightDelta;
    leftSquare += leftDelta * leftDelta;
    rightSquare += rightDelta * rightDelta;
  }
  const scale = Math.sqrt(leftSquare * rightSquare);
  return scale === 0 ? 0 : product / scale;
}

/** A key the arrangement already implies, or null when the notes are too few or too ambiguous to name. */
export function inferMusicalKey(project: Project): string | null {
  const weights = new Array<number>(12).fill(0);
  let total = 0;
  for (const clip of project.clips) {
    if (!clip.notes) continue;
    for (const note of clip.notes) {
      const weight = Math.max(0.05, note.duration) * Math.max(0.05, note.velocity);
      weights[((note.pitch % 12) + 12) % 12] += weight;
      total += weight;
    }
  }
  if (total < 1.5) return null;
  let best = -Infinity;
  let second = -Infinity;
  let name = "";
  for (const [profile, mode] of [
    [MAJOR_PROFILE, "major"],
    [MINOR_PROFILE, "minor"],
  ] as const) {
    for (let tonic = 0; tonic < 12; tonic++) {
      const rotated = profile.map((_, index) => profile[(index - tonic + 12) % 12]);
      const score = pearson(weights, rotated);
      if (score > best) {
        second = best;
        best = score;
        name = `${PITCH_NAMES[tonic]} ${mode}`;
      } else if (score > second) {
        second = score;
      }
    }
  }
  if (best < 0.55 || best - second < 0.04) return null;
  return name;
}

export function loopFromPlayhead(bpm: number, playhead: number, bars: number): LoopRegion {
  const bar = barLength(bpm);
  const start = Math.floor(Math.max(0, playhead) / bar) * bar;
  return { start, end: start + bar * Math.max(1, bars) };
}

function sameProject(a: Project, b: Project): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export function historyReducer(state: History, action: HistoryAction): History {
  if (action.type === "load") return { past: [], present: action.project, future: [] };
  if (action.type === "commit") {
    if (sameProject(state.present, action.project)) return state;
    return {
      past: [...state.past, structuredClone(state.present)].slice(-100),
      present: structuredClone(action.project),
      future: [],
    };
  }
  if (action.type === "undo") {
    const previous = state.past.at(-1);
    if (!previous) return state;
    return {
      past: state.past.slice(0, -1),
      present: previous,
      future: [state.present, ...state.future].slice(0, 100),
    };
  }
  const next = state.future[0];
  if (!next) return state;
  return {
    past: [...state.past, state.present].slice(-100),
    present: next,
    future: state.future.slice(1),
  };
}

function unit(value: unknown, fallback: number): number {
  const number = typeof value === "number" ? value : fallback;
  if (!Number.isFinite(number)) return fallback;
  return Math.min(1, Math.max(0, number));
}

function knownInstrument(value: unknown): InstrumentId | null {
  return INSTRUMENTS.some((item) => item.id === value) ? (value as InstrumentId) : null;
}

function sanitizeTrack(track: Track, index: number, repairNames: boolean): Track {
  const base = makeTrack(track.name || `Audio ${index + 1}`, index, null);
  const raw = (track as { instrument?: unknown }).instrument;
  let instrument = knownInstrument(raw);
  const inferred = inferInstrument(track.name || "");
  const invalid = raw != null && raw !== "" && instrument == null;
  if (repairNames) {
    if (!instrument) instrument = inferred;
    else if (inferred === "drums" && instrument !== "drums" && instrument !== "sampler") instrument = "drums";
  } else if (invalid) {
    instrument = inferred;
  }
  const pads = emptyPads().map((slot, pad) => (typeof track.pads?.[pad] === "string" ? track.pads[pad] : slot));
  return {
    ...base,
    ...track,
    name: track.name || base.name,
    instrument,
    armed: Boolean(track.armed),
    volume: unit(track.volume, 0.8),
    pan: Math.min(1, Math.max(-1, typeof track.pan === "number" ? track.pan : 0)),
    cutoff: unit(track.cutoff, 0.72),
    resonance: unit(track.resonance, 0.16),
    attack: unit(track.attack, 0.08),
    release: unit(track.release, 0.28),
    tone: unit(track.tone, 0.55),
    drive: unit(track.drive, 0.12),
    pads,
  };
}

function sanitizeControls(value: unknown): MidiControl[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const controls: MidiControl[] = [];
  for (const event of value) {
    if (!event || typeof event !== "object") continue;
    const kind = event.kind;
    const time = Number(event.time);
    const amount = Number(event.value);
    if (kind !== "sustain" && kind !== "bend" && kind !== "mod" && kind !== "pressure") continue;
    if (!Number.isFinite(time) || !Number.isFinite(amount)) continue;
    controls.push({
      id: typeof event.id === "string" ? event.id : newId(),
      time: Math.max(0, time),
      kind,
      value: kind === "bend" ? Math.min(1, Math.max(-1, amount)) : Math.min(1, Math.max(0, amount)),
    });
  }
  return controls.length ? controls : undefined;
}

function sanitizeNotes(value: unknown): MidiNote[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const notes: MidiNote[] = [];
  for (const note of value) {
    if (!note || typeof note !== "object") continue;
    const pitch = Number(note.pitch);
    const start = Number(note.start);
    const duration = Number(note.duration);
    const velocity = Number(note.velocity);
    if (!Number.isFinite(pitch) || !Number.isFinite(start) || !(duration > 0)) continue;
    notes.push({
      id: typeof note.id === "string" ? note.id : newId(),
      pitch: Math.min(127, Math.max(0, Math.round(pitch))),
      start: Math.max(0, start),
      duration,
      velocity: unit(velocity, 0.8),
    });
  }
  return notes;
}

function sanitizeCloudAssets(value: unknown): CloudAsset[] {
  if (!Array.isArray(value)) return [];
  const assets: CloudAsset[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const id = typeof item.id === "string" ? item.id : "";
    const storagePath = typeof item.storagePath === "string" ? item.storagePath : "";
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id)) continue;
    if (!isLyriaStoragePath(storagePath) && !isStemStoragePath(storagePath)) continue;
    const type = item.type === "audio/wav" ? "audio/wav" : "audio/mpeg";
    assets.push({
      id,
      name: typeof item.name === "string" && item.name.trim() ? item.name.trim().slice(0, 80) : "Generated clip",
      type,
      storagePath,
      loopBpm: clampBpm(typeof item.loopBpm === "number" ? item.loopBpm : 124),
    });
  }
  return assets;
}

function sanitizeMap(value: unknown): Record<number, MidiTarget> {
  const map: Record<number, MidiTarget> = { ...DEFAULT_MIDI_MAP };
  if (!value || typeof value !== "object") return map;
  for (const [key, target] of Object.entries(value as Record<string, unknown>)) {
    const cc = Number(key);
    if (!Number.isInteger(cc) || cc < 0 || cc > 127) continue;
    if (MIDI_TARGETS.some((item) => item.id === target)) map[cc] = target as MidiTarget;
  }
  return map;
}

export function sanitizeProject(value: Project | null | undefined): Project {
  if (!value || !Array.isArray(value.tracks) || !Array.isArray(value.clips)) return createProject();
  const revision = typeof value.soundRevision === "number" ? value.soundRevision : 0;
  const tracks = value.tracks
    .filter((track) => track && typeof track.id === "string")
    .map((track, index) => sanitizeTrack(track, index, revision < 2));
  const trackIds = new Set(tracks.map((track) => track.id));
  const clips = value.clips
    .filter((clip) => clip && typeof clip.id === "string" && clip.duration >= MIN_CLIP && trackIds.has(clip.trackId))
    .map((clip) => {
      const notes = sanitizeNotes(clip.notes);
      const controls = sanitizeControls(clip.controls);
      const muted = clip.muted === true;
      return notes
        ? { ...clip, notes, controls, muted, assetId: clip.assetId || "" }
        : { ...clip, notes: undefined, controls: undefined, muted };
    });
  const fallback = createProject();
  return {
    name: value.name?.trim() || "Untitled mix",
    bpm: clampBpm(value.bpm),
    tracks,
    clips,
    loop:
      value.loop && value.loop.end > value.loop.start
        ? value.loop
        : fallback.loop,
    loopOn: Boolean(value.loopOn),
    midiMap: sanitizeMap(value.midiMap),
    instrumentsReady: true,
    soundRevision: 2,
    cloudAssets: sanitizeCloudAssets(value.cloudAssets),
  };
}

/** Arm an instrument before recording so the take is not thrown away. */
export function armForRecord(project: Project, activeId: string | null): { project: Project; trackId: string } | null {
  const already = project.tracks.find((track) => track.instrument && track.armed);
  if (already) return { project, trackId: already.id };
  const selected = project.tracks.find((track) => track.id === activeId);
  const existing = (selected?.instrument ? selected : undefined) ?? project.tracks.find((track) => track.instrument);
  if (existing) return { project: setTrack(project, existing.id, { armed: true }), trackId: existing.id };
  const fallback = selected ?? project.tracks[0];
  if (!fallback) return null;
  const instrument = inferInstrument(fallback.name) ?? "keys";
  return { project: setTrack(project, fallback.id, { instrument, armed: true }), trackId: fallback.id };
}

/** Channel 10 pads play the drum kit even while a synth track is selected. */
export function padTrack(project: Project): Track | null {
  const kits = project.tracks.filter((track) => track.instrument === "drums" || track.instrument === "kit-room" || track.instrument === "sampler");
  return kits.find((track) => track.armed) ?? kits.find((track) => /drum/i.test(track.name)) ?? kits[0] ?? null;
}

/** Keys follow the armed melodic track, then the selected instrument. */
export function keyTracks(project: Project, activeId: string | null): Track[] {
  const armed = project.tracks.filter((track) => track.instrument && track.armed);
  if (armed.length) {
    const melodic = armed.filter((track) => track.instrument !== "drums");
    return melodic.length ? melodic : armed;
  }
  const active = project.tracks.find((track) => track.id === activeId && track.instrument);
  if (active) return [active];
  const first = project.tracks.find((track) => track.instrument && track.instrument !== "drums") ?? project.tracks.find((track) => track.instrument);
  return first ? [first] : [];
}

export interface KnobCatch {
  caught: boolean;
  last: number | null;
}

/** Ignore a knob until it travels across the control's current value. A big jump re-locks it. */
export function catchKnob(state: KnobCatch | undefined, current: number, incoming: number): { apply: boolean; state: KnobCatch } {
  let caught = state?.caught ?? false;
  const last = state?.last ?? null;
  if (caught && last != null && Math.abs(incoming - last) > 0.45) caught = false;
  if (!caught) {
    const near = Math.abs(incoming - current) <= 0.03;
    const crossed = last != null && (last - current) * (incoming - current) <= 0;
    if (!near && !crossed) return { apply: false, state: { caught: false, last: incoming } };
  }
  return { apply: true, state: { caught: true, last: incoming } };
}

export function knobReadout(name: string, target: MidiTarget, value: number): string {
  if (target === "volume") return `${name} volume ${volumeDb(value)}`;
  if (target === "pan") {
    const pan = Math.min(1, Math.max(-1, value));
    if (Math.abs(pan) < 0.05) return `${name} pan center`;
    return `${name} pan ${pan < 0 ? "left" : "right"} ${Math.round(Math.abs(pan) * 100)}`;
  }
  const label = MIDI_TARGETS.find((item) => item.id === target)?.label ?? target;
  return `${name} ${label.toLowerCase()} ${Math.round(Math.min(1, Math.max(0, value)) * 100)}`;
}

/** Prog Change retunes the selected synth. A Drums track stays on the kit. */
export function applyProgram(
  project: Project,
  activeId: string | null,
  program: number,
): { project: Project; changed: boolean } {
  const track = project.tracks.find((item) => item.id === activeId);
  if (!track || !track.instrument || track.instrument === "drums" || track.instrument === "kit-room") return { project, changed: false };
  const instrument = presetFromProgram(program);
  if (instrument === "drums" || instrument === "kit-room" || instrument === track.instrument) return { project, changed: false };
  return { project: setTrack(project, track.id, { instrument }), changed: true };
}

export function assignMidi(map: Record<number, MidiTarget>, cc: number, target: MidiTarget): Record<number, MidiTarget> {
  const next: Record<number, MidiTarget> = {};
  for (const [key, current] of Object.entries(map)) {
    if (current !== target && Number(key) !== cc) next[Number(key)] = current;
  }
  next[cc] = target;
  return next;
}

export function initialHistory(project = createProject()): History {
  return { past: [], present: project, future: [] };
}

function clampFades(clip: Clip): Clip {
  let fadeIn = Math.max(0, clip.fadeIn);
  let fadeOut = Math.max(0, clip.fadeOut);
  const sum = fadeIn + fadeOut;
  if (sum > clip.duration && sum > 0) {
    const scale = clip.duration / sum;
    fadeIn *= scale;
    fadeOut *= scale;
  }
  return { ...clip, fadeIn, fadeOut };
}

export function setTrack(
  project: Project,
  id: string,
  patch: Partial<Omit<Track, "id" | "pads">> & { pads?: (string | null)[] },
): Project {
  return {
    ...project,
    tracks: project.tracks.map((track) => (track.id === id ? { ...track, ...patch } : track)),
  };
}

/** Audio track with no instrument, so a generated clip is not retargeted to a synth or kit. */
export function addBareTrack(project: Project, name: string): Project {
  const index = project.tracks.length;
  const label = name.trim().slice(0, 48) || `Audio ${index + 1}`;
  return {
    ...project,
    tracks: [...project.tracks, makeTrack(label, index, null)],
  };
}

export interface StemPlacement {
  stem: StemName;
  assetId: string;
  duration: number;
}

/** Keep the source clip, silence it, and lay each stem on a new audio track at the same window. */
export function splitIntoTracks(project: Project, clipId: string, stems: StemPlacement[]): Project | null {
  const clip = project.clips.find((item) => item.id === clipId);
  if (!clip || isMidiClip(clip) || !lyriaAsset(project, clip)) return null;
  const byName = new Map(stems.map((stem) => [stem.stem, stem]));
  if (!STEM_NAMES.every((name) => byName.has(name))) return null;
  const windows = STEM_NAMES.map((name) => {
    const stem = byName.get(name)!;
    const available = stem.duration - clip.offset;
    const duration = Math.min(clip.duration, available);
    return { name, stem, duration };
  });
  if (windows.some((item) => item.duration < MIN_CLIP)) return null;
  let next: Project = {
    ...project,
    clips: project.clips.map((item) => (item.id === clip.id ? { ...item, muted: true } : item)),
  };
  const clips = [...next.clips];
  for (const item of windows) {
    next = addBareTrack(next, stemTrackName(item.name));
    const track = next.tracks[next.tracks.length - 1];
    clips.push(
      clampFades({
        id: newId(),
        trackId: track.id,
        assetId: item.stem.assetId,
        name: stemTrackName(item.name),
        start: clip.start,
        offset: clip.offset,
        duration: item.duration,
        fadeIn: clip.fadeIn,
        fadeOut: clip.fadeOut,
      }),
    );
  }
  return { ...next, clips };
}

export function addTrack(project: Project, name?: string, instrument: InstrumentId | null = null): Project {
  const index = project.tracks.length;
  const label = name || (instrument ? `Keys ${index + 1}` : `Audio ${index + 1}`);
  return {
    ...project,
    tracks: [...project.tracks, makeTrack(label, index, instrument ?? inferInstrument(label))],
  };
}

export function removeTrack(project: Project, id: string): Project {
  return {
    ...project,
    tracks: project.tracks.filter((track) => track.id !== id),
    clips: project.clips.filter((clip) => clip.trackId !== id),
  };
}

export interface Placement {
  assetId: string;
  name: string;
  duration: number;
}

/** Lay clips end to end on one track, or give each file its own new track. */
export function placeClips(
  project: Project,
  items: Placement[],
  trackId: string | null,
  time: number,
  bareTrack = false,
): { project: Project; ids: string[] } {
  if (!items.length) return { project, ids: [] };
  let next = project;
  const ids: string[] = [];
  if (!trackId || !next.tracks.some((track) => track.id === trackId)) {
    const clips = [...next.clips];
    items.forEach((item) => {
      next = bareTrack ? addBareTrack(next, item.name) : addTrack(next, item.name);
      const track = next.tracks[next.tracks.length - 1];
      const clip = clipFrom(track.id, item, 0);
      ids.push(clip.id);
      clips.push(clip);
    });
    return { project: { ...next, clips }, ids };
  }
  let cursor = snapTime(Math.max(0, time), next.bpm, false);
  const clips = [...next.clips];
  items.forEach((item) => {
    const clip = clipFrom(trackId, item, cursor);
    ids.push(clip.id);
    clips.push(clip);
    cursor += item.duration;
  });
  return { project: { ...next, clips }, ids };
}

function clipFrom(trackId: string, item: Placement, start: number): Clip {
  return clampFades({
    id: newId(),
    trackId,
    assetId: item.assetId,
    name: item.name,
    start: Math.max(0, start),
    offset: 0,
    duration: Math.max(MIN_CLIP, item.duration),
    fadeIn: 0,
    fadeOut: 0,
  });
}

export interface MoveOrigin {
  id: string;
  start: number;
  trackIndex: number;
}

export function moveClips(
  project: Project,
  origins: MoveOrigin[],
  dt: number,
  trackDelta: number,
): Project {
  if (!origins.length || !project.tracks.length) return project;
  let shift = dt;
  const minStart = Math.min(...origins.map((origin) => origin.start));
  if (minStart + shift < 0) shift = -minStart;
  let rows = trackDelta;
  const minRow = Math.min(...origins.map((origin) => origin.trackIndex));
  const maxRow = Math.max(...origins.map((origin) => origin.trackIndex));
  if (minRow + rows < 0) rows = -minRow;
  if (maxRow + rows > project.tracks.length - 1) rows = project.tracks.length - 1 - maxRow;
  const byId = new Map(origins.map((origin) => [origin.id, origin]));
  return {
    ...project,
    clips: project.clips.map((clip) => {
      const origin = byId.get(clip.id);
      if (!origin) return clip;
      const track = project.tracks[origin.trackIndex + rows];
      return { ...clip, start: origin.start + shift, trackId: track.id };
    }),
  };
}

export function trimClip(
  project: Project,
  id: string,
  edge: "start" | "end",
  time: number,
  sourceDuration: number,
): Project {
  return {
    ...project,
    clips: project.clips.map((clip) => {
      if (clip.id !== id) return clip;
      if (edge === "start") {
        const end = clip.start + clip.duration;
        let start = Math.min(Math.max(0, time), end - MIN_CLIP);
        let offset = clip.offset + (start - clip.start);
        if (offset < 0) {
          start -= offset;
          offset = 0;
        }
        const duration = end - start;
        if (duration < MIN_CLIP) return clip;
        const next = clampFades({ ...clip, start, offset, duration });
        if (clip.notes) next.notes = cropNotes(clip.notes, start - clip.start, duration);
        if (clip.controls) next.controls = cropControls(clip.controls, start - clip.start, duration);
        return next;
      }
      const max = isMidiClip(clip) ? clip.duration + 64 : Math.max(MIN_CLIP, sourceDuration - clip.offset);
      const duration = Math.min(max, Math.max(MIN_CLIP, time - clip.start));
      const next = clampFades({ ...clip, duration });
      if (clip.notes) next.notes = cropNotes(clip.notes, 0, duration);
      if (clip.controls) next.controls = cropControls(clip.controls, 0, duration);
      return next;
    }),
  };
}

export function setFade(
  project: Project,
  id: string,
  edge: "in" | "out",
  seconds: number,
): Project {
  return {
    ...project,
    clips: project.clips.map((clip) => {
      if (clip.id !== id) return clip;
      const next =
        edge === "in"
          ? { ...clip, fadeIn: Math.max(0, seconds) }
          : { ...clip, fadeOut: Math.max(0, seconds) };
      return clampFades(next);
    }),
  };
}

export function deleteClips(project: Project, ids: string[]): Project {
  const selected = new Set(ids);
  return { ...project, clips: project.clips.filter((clip) => !selected.has(clip.id)) };
}

export function splitAt(
  project: Project,
  ids: string[],
  time: number,
): { project: Project; ids: string[] } {
  const chosen = new Set(ids);
  const hits = project.clips.filter((clip) => {
    const inside = time > clip.start + MIN_CLIP && time < clip.start + clip.duration - MIN_CLIP;
    return inside && (chosen.size === 0 || chosen.has(clip.id));
  });
  if (!hits.length) return { project, ids: [] };
  const hitIds = new Set(hits.map((clip) => clip.id));
  const clips: Clip[] = [];
  const selection: string[] = [];
  for (const clip of project.clips) {
    if (!hitIds.has(clip.id)) {
      clips.push(clip);
      continue;
    }
    const leftDuration = time - clip.start;
    const rightId = newId();
    const parts = clip.notes ? splitNotes(clip.notes, leftDuration) : null;
    const controlParts = splitControls(clip.controls, leftDuration);
    const left = clampFades({ ...clip, duration: leftDuration, fadeOut: 0, notes: parts?.left, controls: controlParts.left });
    const right = clampFades({
      ...clip,
      id: rightId,
      start: time,
      offset: clip.offset + leftDuration,
      duration: clip.duration - leftDuration,
      fadeIn: 0,
      notes: parts?.right,
      controls: controlParts.right,
    });
    clips.push(left, right);
    selection.push(left.id, right.id);
  }
  return { project: { ...project, clips }, ids: selection };
}

export function duplicateClips(
  project: Project,
  ids: string[],
): { project: Project; ids: string[] } {
  const selected = new Set(ids);
  const clips = project.clips.filter((clip) => selected.has(clip.id));
  if (!clips.length) return { project, ids: [] };
  const minStart = Math.min(...clips.map((clip) => clip.start));
  const maxEnd = Math.max(...clips.map((clip) => clip.start + clip.duration));
  const shift = Math.max(MIN_CLIP, maxEnd - minStart);
  const copies = clips.map((clip) => ({
    ...clip,
    id: newId(),
    start: clip.start + shift,
    notes: cloneNotes(clip.notes),
    controls: cloneControls(clip.controls),
  }));
  return {
    project: { ...project, clips: [...project.clips, ...copies] },
    ids: copies.map((clip) => clip.id),
  };
}

export interface ClipboardClip {
  clip: Clip;
  trackIndex: number;
}

export function copyClips(project: Project, ids: string[]): ClipboardClip[] {
  const selected = new Set(ids);
  return project.clips
    .filter((clip) => selected.has(clip.id))
    .map((clip) => ({
      clip: { ...clip },
      trackIndex: Math.max(0, project.tracks.findIndex((track) => track.id === clip.trackId)),
    }));
}

export function pasteClips(
  project: Project,
  board: ClipboardClip[],
  at: number,
): { project: Project; ids: string[] } {
  if (!board.length || !project.tracks.length) return { project, ids: [] };
  const minStart = Math.min(...board.map((item) => item.clip.start));
  const ids: string[] = [];
  const clips = board.map(({ clip, trackIndex }) => {
    const id = newId();
    ids.push(id);
    const track = project.tracks[Math.min(project.tracks.length - 1, Math.max(0, trackIndex))];
    return {
      ...clip,
      id,
      trackId: track.id,
      start: Math.max(0, at + (clip.start - minStart)),
      notes: cloneNotes(clip.notes),
      controls: cloneControls(clip.controls),
    };
  });
  return { project: { ...project, clips: [...project.clips, ...clips] }, ids };
}

/** Explicit fade handles. 1 inside the clip body, falling to 0 through each fade. */
export function explicitFade(clip: Clip, time: number): number {
  const local = time - clip.start;
  if (local < 0 || local > clip.duration) return 0;
  let gain = 1;
  if (clip.fadeIn > 0 && local < clip.fadeIn) gain *= local / clip.fadeIn;
  if (clip.fadeOut > 0 && local > clip.duration - clip.fadeOut) {
    gain *= (clip.duration - local) / clip.fadeOut;
  }
  return Math.min(1, Math.max(0, gain));
}

function pairGain(progress: number, earlier: boolean, earlierContinues: boolean): number {
  const u = Math.min(1, Math.max(0, progress));
  if (earlierContinues) {
    if (earlier) return u < 0.5 ? Math.cos(u * Math.PI) : Math.sin((u - 0.5) * Math.PI);
    return u < 0.5 ? Math.sin(u * Math.PI) : Math.cos((u - 0.5) * Math.PI);
  }
  return earlier ? Math.cos(u * Math.PI * 0.5) : Math.sin(u * Math.PI * 0.5);
}

/** Equal-power overlap. A clip that fully covers another dips and returns. */
export function crossfadeGain(clip: Clip, time: number, sameTrack: Clip[]): number {
  let gain = 1;
  const clipEnd = clip.start + clip.duration;
  for (const other of sameTrack) {
    if (other.id === clip.id) continue;
    const otherEnd = other.start + other.duration;
    const overlapStart = Math.max(clip.start, other.start);
    const overlapEnd = Math.min(clipEnd, otherEnd);
    if (overlapEnd - overlapStart < 0.0005) continue;
    if (time < overlapStart || time > overlapEnd) continue;
    const progress = (time - overlapStart) / (overlapEnd - overlapStart);
    const earlier =
      clip.start < other.start || (clip.start === other.start && clip.id < other.id);
    const earlierEnd = earlier ? clipEnd : otherEnd;
    const laterEnd = earlier ? otherEnd : clipEnd;
    gain = Math.min(gain, pairGain(progress, earlier, earlierEnd > laterEnd + 0.01));
  }
  return gain;
}

export function clipGainAt(clip: Clip, time: number, sameTrack: Clip[]): number {
  return Math.min(explicitFade(clip, time), crossfadeGain(clip, time, sameTrack));
}
