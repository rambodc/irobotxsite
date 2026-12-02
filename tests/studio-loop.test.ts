import { describe, expect, it } from "vitest";
import { createProject, inferMusicalKey, placeClips, type MidiNote, type Project } from "../src/mini-apps/studio/model";
import { loopToBars } from "../src/mini-apps/studio/loop";
import { clipTitle, isOwnedStudioPath, studioErrorMessage } from "../src/mini-apps/studio/lyria";

function sine(frames: number, period: number): Float32Array {
  const channel = new Float32Array(frames);
  for (let index = 0; index < frames; index++) channel[index] = Math.sin((index / period) * Math.PI * 2);
  return channel;
}

function note(pitch: number, duration = 1): MidiNote {
  return { id: `n-${pitch}-${duration}`, pitch, start: 0, duration, velocity: 0.8 };
}

function withNotes(notes: MidiNote[]): Project {
  const project = createProject();
  project.clips = [
    {
      id: "clip",
      trackId: project.tracks[0].id,
      assetId: "",
      name: "Keys",
      start: 0,
      offset: 0,
      duration: 4,
      fadeIn: 0,
      fadeOut: 0,
      notes,
    },
  ];
  return project;
}

describe("lyria loop trim", () => {
  it("keeps a whole number of bars and joins the end to the following sample", () => {
    const channel = sine(5000, 200);
    const looped = loopToBars([channel], 1000, 120);
    expect(looped.bars).toBe(2);
    expect(looped.channels[0].length).toBe(4000);
    expect(looped.duration).toBe(4);
    expect(looped.channels[0][0]).toBeCloseTo(channel[4000], 5);
    expect(looped.channels[0][3999]).toBeCloseTo(channel[3999], 5);
  });

  it("leaves a clip that is shorter than one bar uncut", () => {
    const channel = sine(100, 20);
    const looped = loopToBars([channel], 1000, 120);
    expect(looped.bars).toBe(0);
    expect(looped.channels[0].length).toBe(100);
  });

  it("crossfades a constant level so the loop point matches the start", () => {
    const channel = new Float32Array(3000);
    channel.fill(0.4);
    const looped = loopToBars([channel], 1000, 120);
    expect(looped.bars).toBe(1);
    expect(looped.channels[0][0]).toBeCloseTo(0.4, 5);
    expect(looped.channels[0].at(-1)).toBeCloseTo(0.4, 5);
  });
});

describe("musical key and generated clip placement", () => {
  it("names a key when the notes agree and stays quiet when they do not", () => {
    expect(inferMusicalKey(createProject())).toBeNull();
    expect(inferMusicalKey(withNotes([note(60)]))).toBeNull();
    expect(inferMusicalKey(withNotes([note(60, 2), note(64, 2), note(67, 2)]))).toBe("C major");
    expect(inferMusicalKey(withNotes([note(60, 2), note(63, 2), note(67, 2)]))).toBe("C minor");
  });

  it("puts a generated clip on a new audio track when nothing is selected", () => {
    const project = createProject();
    const placed = placeClips(project, [{ assetId: "asset", name: "dusty boom-bap drums", duration: 4 }], null, 0, true);
    const track = placed.project.tracks.at(-1);
    expect(track?.name).toBe("dusty boom-bap drums");
    expect(track?.instrument).toBeNull();
    expect(placed.project.clips.at(-1)?.trackId).toBe(track?.id);
  });

  it("describes cap, blocked, and network failures", () => {
    expect(studioErrorMessage({ code: "functions/resource-exhausted", message: "You've used today's 50 music generations. The limit resets at midnight UTC." })).toMatch(/50 music generations/);
    expect(studioErrorMessage({ code: "functions/failed-precondition", message: "That prompt was blocked by the music safety filter. Try a different description." })).toMatch(/blocked/);
    expect(studioErrorMessage({ code: "functions/unavailable" })).toMatch(/didn't respond/);
    expect(clipTitle("  warm   Rhodes chords in F minor that go on and on and on past the label")).toMatch(/…$/);
    expect(isOwnedStudioPath("abc1234567", "users/abc1234567/studio/11111111-1111-4111-8111-111111111111.mp3")).toBe(true);
    expect(isOwnedStudioPath("abc1234567", "users/someoneelse/studio/11111111-1111-4111-8111-111111111111.mp3")).toBe(false);
    expect(isOwnedStudioPath("abc1234567", "users/abc1234567/studio/stems/11111111-1111-4111-8111-111111111111/vocals.wav")).toBe(true);
    expect(isOwnedStudioPath("abc1234567", "users/abc1234567/studio/stems/11111111-1111-4111-8111-111111111111/violin.wav")).toBe(false);
  });
});
