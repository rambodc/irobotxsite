import { describe, expect, it } from "vitest";
import {
  clipGainAt,
  deleteClips,
  duplicateClips,
  historyReducer,
  initialHistory,
  moveClips,
  pasteClips,
  copyClips,
  setFade,
  snapTime,
  splitAt,
  trimClip,
  createProject,
  isLyriaStoragePath,
  isStemStoragePath,
  lyriaAsset,
  splitIntoTracks,
  STEM_NAMES,
  type Clip,
  type Project,
} from "../src/mini-apps/studio/model";
import { encodeMp3, encodeWav } from "../src/mini-apps/studio/encode";

function clip(partial: Partial<Clip> & Pick<Clip, "id" | "start" | "duration">): Clip {
  return {
    trackId: "t1",
    assetId: "a",
    name: partial.id,
    offset: 0,
    fadeIn: 0,
    fadeOut: 0,
    ...partial,
  };
}

function project(clips: Clip[]): Project {
  return {
    name: "Test",
    bpm: 120,
    tracks: [
      { id: "t1", name: "A", color: "#fff", mute: false, solo: false, volume: 0.8, pan: 0 },
      { id: "t2", name: "B", color: "#fff", mute: false, solo: false, volume: 0.8, pan: 0 },
    ],
    clips,
    loop: { start: 0, end: 8 },
    loopOn: false,
  };
}

describe("pulse studio edits", () => {
  it("snaps to the beat and can be turned off", () => {
    expect(snapTime(1.24, 120, true)).toBe(1);
    expect(snapTime(1.26, 120, true)).toBe(1.5);
    expect(snapTime(-2, 120, true)).toBe(0);
    expect(snapTime(1.26, 120, false)).toBe(1.26);
  });

  it("moves a group without letting it cross zero or the track list", () => {
    const start = project([clip({ id: "a", start: 1, duration: 2 }), clip({ id: "b", start: 4, duration: 1, trackId: "t2" })]);
    const moved = moveClips(
      start,
      [
        { id: "a", start: 1, trackIndex: 0 },
        { id: "b", start: 4, trackIndex: 1 },
      ],
      -5,
      3,
    );
    const a = moved.clips.find((item) => item.id === "a");
    const b = moved.clips.find((item) => item.id === "b");
    expect(a?.start).toBe(0);
    expect(b?.start).toBe(3);
    expect(a?.trackId).toBe("t1");
    expect(b?.trackId).toBe("t2");
  });

  it("trims the source window and keeps the other edge fixed", () => {
    const start = project([clip({ id: "a", start: 2, offset: 1, duration: 4 })]);
    const trimmed = trimClip(start, "a", "start", 3, 10);
    const item = trimmed.clips[0];
    expect(item.start).toBe(3);
    expect(item.offset).toBe(2);
    expect(item.duration).toBe(3);
    const extended = trimClip(trimmed, "a", "end", 20, 10);
    expect(extended.clips[0].duration).toBe(8);
  });

  it("splits under the playhead and preserves the source range", () => {
    const start = project([clip({ id: "a", start: 0, offset: 0.5, duration: 4, fadeIn: 0.2, fadeOut: 0.4 })]);
    const result = splitAt(start, [], 1.5);
    expect(result.ids).toHaveLength(2);
    const [left, right] = result.project.clips;
    expect(left.duration + right.duration).toBeCloseTo(4);
    expect(right.offset).toBeCloseTo(2);
    expect(right.start).toBeCloseTo(1.5);
    expect(left.fadeOut).toBe(0);
    expect(right.fadeIn).toBe(0);
    expect(left.fadeIn).toBeCloseTo(0.2);
    expect(right.fadeOut).toBeCloseTo(0.4);
  });

  it("clamps fades so they cannot overlap each other", () => {
    const faded = setFade(setFade(project([clip({ id: "a", start: 0, duration: 2 })]), "a", "in", 1.5), "a", "out", 1.5);
    const item = faded.clips[0];
    expect(item.fadeIn + item.fadeOut).toBeCloseTo(2);
  });

  it("duplicates after the selection and pastes at the playhead", () => {
    const start = project([clip({ id: "a", start: 1, duration: 2 })]);
    const duplicated = duplicateClips(start, ["a"]);
    expect(duplicated.project.clips.map((item) => item.start)).toEqual([1, 3]);
    const board = copyClips(start, ["a"]);
    const pasted = pasteClips(deleteClips(start, ["a"]), board, 5);
    expect(pasted.project.clips[0].start).toBe(5);
    expect(pasted.ids).toHaveLength(1);
  });

  it("crossfades an overlap with equal power and ducks a clip that covers another", () => {
    const left = clip({ id: "a", start: 0, duration: 4 });
    const right = clip({ id: "b", start: 2, duration: 4 });
    expect(clipGainAt(left, 3, [left, right])).toBeCloseTo(Math.SQRT1_2, 2);
    expect(clipGainAt(right, 3, [left, right])).toBeCloseTo(Math.SQRT1_2, 2);
    expect(clipGainAt(left, 1, [left, right])).toBeCloseTo(1);
    const bed = clip({ id: "bed", start: 0, duration: 10 });
    const over = clip({ id: "over", start: 4, duration: 2 });
    expect(clipGainAt(bed, 5, [bed, over])).toBeCloseTo(0, 2);
    expect(clipGainAt(over, 5, [bed, over])).toBeCloseTo(1, 2);
    expect(clipGainAt(bed, 4.5, [bed, over])).toBeCloseTo(Math.SQRT1_2, 2);
    expect(clipGainAt(over, 4.5, [bed, over])).toBeCloseTo(Math.SQRT1_2, 2);
  });

  it("fades in and out from the clip handles", () => {
    const item = clip({ id: "a", start: 2, duration: 4, fadeIn: 1, fadeOut: 1 });
    expect(clipGainAt(item, 2, [item])).toBeCloseTo(0);
    expect(clipGainAt(item, 2.5, [item])).toBeCloseTo(0.5);
    expect(clipGainAt(item, 3.5, [item])).toBeCloseTo(1);
    expect(clipGainAt(item, 5.5, [item])).toBeCloseTo(0.5);
    expect(clipGainAt(item, 6, [item])).toBeCloseTo(0);
  });

  it("undo and redo restore the previous arrangement", () => {
    let history = initialHistory(project([]));
    history = historyReducer(history, { type: "commit", project: project([clip({ id: "a", start: 0, duration: 1 })]) });
    expect(history.present.clips).toHaveLength(1);
    history = historyReducer(history, { type: "undo" });
    expect(history.present.clips).toHaveLength(0);
    history = historyReducer(history, { type: "redo" });
    expect(history.present.clips).toHaveLength(1);
    const again = historyReducer(history, { type: "commit", project: history.present });
    expect(again.past).toHaveLength(history.past.length);
  });
});

async function readBlob(blob: Blob): Promise<ArrayBuffer> {
  if (typeof blob.arrayBuffer === "function") return blob.arrayBuffer();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(blob);
  });
}

describe("pulse studio encoders", () => {
  it("writes a 16-bit stereo wav that round-trips", async () => {
    const frames = 480;
    const left = new Float32Array(frames);
    const right = new Float32Array(frames);
    for (let index = 0; index < frames; index++) {
      left[index] = Math.sin((2 * Math.PI * 440 * index) / 48000) * 0.5;
      right[index] = left[index] * -1;
    }
    const blob = encodeWav([left, right], 48000);
    const bytes = new DataView(await readBlob(blob));
    expect(String.fromCharCode(bytes.getUint8(0), bytes.getUint8(1), bytes.getUint8(2), bytes.getUint8(3))).toBe("RIFF");
    expect(bytes.getUint16(20, true)).toBe(1);
    expect(bytes.getUint16(22, true)).toBe(2);
    expect(bytes.getUint32(24, true)).toBe(48000);
    const sample = bytes.getInt16(44 + 10 * 4, true) / 0x7fff;
    expect(Math.abs(sample - left[10])).toBeLessThan(0.001);
    expect(bytes.byteLength).toBe(44 + frames * 4);
  });

  it("encodes a playable mp3 frame", async () => {
    const frames = 48000;
    const tone = new Float32Array(frames);
    for (let index = 0; index < frames; index++) tone[index] = Math.sin((2 * Math.PI * 220 * index) / 48000) * 0.4;
    const blob = await encodeMp3([tone, tone], 48000, 128);
    const bytes = new Uint8Array(await readBlob(blob));
    expect(blob.type).toBe("audio/mpeg");
    expect(bytes.length).toBeGreaterThan(500);
    expect(bytes[0]).toBe(0xff);
    expect(bytes[1] & 0xe0).toBe(0xe0);
  });
});

describe("stem split", () => {
  const storagePath = "users/abcdefghij/studio/11111111-1111-4111-8111-111111111111.mp3";
  const stemPath = "users/abcdefghij/studio/stems/11111111-1111-4111-8111-111111111111/drums.wav";

  it("lays six stems on the source window and mutes only that Lyria clip", () => {
    const base = createProject();
    const source = base.tracks[0];
    const project: Project = {
      ...base,
      clips: [
        {
          id: "lyria",
          trackId: source.id,
          assetId: "asset-1",
          name: "dusty drums",
          start: 4,
          offset: 0.5,
          duration: 8,
          fadeIn: 0,
          fadeOut: 0,
        },
        {
          id: "upload",
          trackId: source.id,
          assetId: "local",
          name: "imported",
          start: 1,
          offset: 0,
          duration: 2,
          fadeIn: 0,
          fadeOut: 0,
        },
      ],
      cloudAssets: [
        { id: "asset-1", name: "dusty drums", type: "audio/mpeg", storagePath, loopBpm: 100 },
        { id: "stem-asset", name: "Drums", type: "audio/wav", storagePath: stemPath, loopBpm: 100 },
      ],
    };
    expect(lyriaAsset(project, project.clips[0])?.id).toBe("asset-1");
    expect(lyriaAsset(project, project.clips[1])).toBeNull();
    expect(isLyriaStoragePath(storagePath)).toBe(true);
    expect(isLyriaStoragePath(stemPath)).toBe(false);
    expect(isStemStoragePath(stemPath)).toBe(true);
    const split = splitIntoTracks(
      project,
      "lyria",
      STEM_NAMES.map((stem) => ({ stem, assetId: `stem-${stem}`, duration: 30 })),
    );
    expect(split).not.toBeNull();
    const original = split!.clips.find((item) => item.id === "lyria");
    const upload = split!.clips.find((item) => item.id === "upload");
    expect(original?.muted).toBe(true);
    expect(original?.trackId).toBe(source.id);
    expect(upload?.muted).toBeFalsy();
    const added = split!.tracks.slice(base.tracks.length);
    expect(added.map((track) => track.name)).toEqual(["Drums", "Bass", "Vocals", "Guitar", "Piano", "Other"]);
    expect(added.every((track) => track.instrument === null)).toBe(true);
    for (const track of added) {
      const stem = split!.clips.find((item) => item.trackId === track.id);
      expect(stem?.start).toBe(4);
      expect(stem?.offset).toBe(0.5);
      expect(stem?.duration).toBe(8);
    }
    expect(splitIntoTracks(project, "upload", STEM_NAMES.map((stem) => ({ stem, assetId: stem, duration: 30 })))).toBeNull();
  });
});
