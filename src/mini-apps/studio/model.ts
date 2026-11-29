/** Project model and pure edit operations for Pulse Studio.
 *  Time is seconds. Audio buffers live outside the project so undo stays cheap.
 */

export const MIN_CLIP = 0.05;
export const BEATS_PER_BAR = 4;
export const MIN_BPM = 40;
export const MAX_BPM = 300;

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
}

export interface LoopRegion {
  start: number;
  end: number;
}

export interface Project {
  name: string;
  bpm: number;
  tracks: Track[];
  clips: Clip[];
  loop: LoopRegion;
  loopOn: boolean;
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
const NAMES = ["Vocals", "Drums", "Bass", "Synth Lead", "Perc", "Music"];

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
    tracks: NAMES.slice(0, 4).map((name, index) => makeTrack(name, index)),
    clips: [],
    loop: { start: 0, end: barLength(124) * 8 },
    loopOn: false,
  };
}

function makeTrack(name: string, index: number): Track {
  return {
    id: newId(),
    name,
    color: PALETTE[index % PALETTE.length],
    mute: false,
    solo: false,
    volume: 0.8,
    pan: 0,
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

/** Quadratic taper so the fader spends more travel in the quiet range. */
export function volumeGain(volume: number): number {
  const value = Math.min(1, Math.max(0, volume));
  return value * value;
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

export function sanitizeProject(value: Project | null | undefined): Project {
  if (!value || !Array.isArray(value.tracks) || !Array.isArray(value.clips)) return createProject();
  const tracks = value.tracks.filter((track) => track && typeof track.id === "string");
  const trackIds = new Set(tracks.map((track) => track.id));
  const clips = value.clips.filter(
    (clip) => clip && typeof clip.id === "string" && clip.duration >= MIN_CLIP && trackIds.has(clip.trackId),
  );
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
  };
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
  patch: Partial<Pick<Track, "name" | "mute" | "solo" | "volume" | "pan">>,
): Project {
  return {
    ...project,
    tracks: project.tracks.map((track) => (track.id === id ? { ...track, ...patch } : track)),
  };
}

export function addTrack(project: Project, name?: string): Project {
  const index = project.tracks.length;
  return {
    ...project,
    tracks: [...project.tracks, makeTrack(name || `Audio ${index + 1}`, index)],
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
): { project: Project; ids: string[] } {
  if (!items.length) return { project, ids: [] };
  let next = project;
  const ids: string[] = [];
  if (!trackId || !next.tracks.some((track) => track.id === trackId)) {
    const clips = [...next.clips];
    items.forEach((item) => {
      next = addTrack(next, item.name);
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
        return clampFades({ ...clip, start, offset, duration });
      }
      const max = Math.max(MIN_CLIP, sourceDuration - clip.offset);
      const duration = Math.min(max, Math.max(MIN_CLIP, time - clip.start));
      return clampFades({ ...clip, duration });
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
    const left = clampFades({ ...clip, duration: leftDuration, fadeOut: 0 });
    const right = clampFades({
      ...clip,
      id: rightId,
      start: time,
      offset: clip.offset + leftDuration,
      duration: clip.duration - leftDuration,
      fadeIn: 0,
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
  const copies = clips.map((clip) => ({ ...clip, id: newId(), start: clip.start + shift }));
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
    return { ...clip, id, trackId: track.id, start: Math.max(0, at + (clip.start - minStart)) };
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
