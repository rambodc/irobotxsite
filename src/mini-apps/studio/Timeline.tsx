import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, PointerEvent as ReactPointerEvent } from "react";
import {
  BEATS_PER_BAR,
  barLength,
  beatLength,
  moveClips,
  projectEnd,
  setFade,
  inferInstrument,
  INSTRUMENT_GROUPS,
  INSTRUMENTS,
  setTrack,
  snapTime,
  type InstrumentId,
  trimClip,
  volumeDb,
  lyriaAsset,
  type Clip,
  type Project,
} from "./model";
import { drawWaveform } from "./waveform";
import type { Asset } from "./assets";

const LANE_H = 136;

interface Playback {
  playing: boolean;
  follow: boolean;
  pxPerSec: number;
  getPlayhead: () => number;
}

interface Props {
  project: Project;
  assets: Map<string, Asset>;
  selection: string[];
  snap: boolean;
  pxPerSec: number;
  playback: { current: Playback };
  dropTrack: string | null;
  onPxPerSec: (value: number) => void;
  onPreview: (project: Project | null) => void;
  onCommit: (project: Project) => void;
  onSelect: (ids: string[]) => void;
  onSeek: (time: number) => void;
  onRemoveTrack: (id: string) => void;
  activeTrackId: string | null;
  onActive: (id: string) => void;
  onEditMidi: (id: string) => void;
  onNotice: (text: string) => void;
  splittingId: string | null;
  onSplit: (clipId: string) => void;
}

export default function Timeline({
  project,
  assets,
  selection,
  snap,
  pxPerSec,
  playback,
  dropTrack,
  onPxPerSec,
  onPreview,
  onCommit,
  onSelect,
  onSeek,
  onRemoveTrack,
  activeTrackId,
  onActive,
  onEditMidi,
  onNotice,
  splittingId,
  onSplit,
}: Props) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const sideRef = useRef<HTMLDivElement>(null);
  const lanesRef = useRef<HTMLDivElement>(null);
  const headRef = useRef<HTMLDivElement>(null);
  const markRef = useRef<HTMLDivElement>(null);
  const [marquee, setMarquee] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const beat = beatLength(project.bpm);
  const bar = beat * BEATS_PER_BAR;
  const duration = Math.max(projectEnd(project) + 16, 36);
  const contentWidth = Math.max(800, duration * pxPerSec);
  const ticks = useMemo(() => buildTicks(project.bpm, contentWidth, pxPerSec), [project.bpm, contentWidth, pxPerSec]);

  useEffect(() => {
    const time = scrollRef.current;
    const side = sideRef.current;
    if (!time || !side) return;
    const fromTime = () => {
      if (side.scrollTop !== time.scrollTop) side.scrollTop = time.scrollTop;
    };
    const fromSide = () => {
      if (time.scrollTop !== side.scrollTop) time.scrollTop = side.scrollTop;
    };
    time.addEventListener("scroll", fromTime);
    side.addEventListener("scroll", fromSide);
    return () => {
      time.removeEventListener("scroll", fromTime);
      side.removeEventListener("scroll", fromSide);
    };
  }, []);

  useEffect(() => {
    const scroll = scrollRef.current;
    if (!scroll) return;
    const onWheel = (event: WheelEvent) => {
      if (!(event.ctrlKey || event.metaKey)) {
        if (event.deltaX !== 0) playback.current.follow = false;
        const canScrollY = scroll.scrollHeight > scroll.clientHeight + 4;
        if (!canScrollY && Math.abs(event.deltaY) > Math.abs(event.deltaX) && !event.shiftKey) {
          event.preventDefault();
          scroll.scrollLeft += event.deltaY;
          playback.current.follow = false;
        }
        return;
      }
      event.preventDefault();
      const rect = scroll.getBoundingClientRect();
      const viewportX = event.clientX - rect.left;
      const laneX = scroll.scrollLeft + viewportX;
      const current = playback.current.pxPerSec;
      const next = Math.min(360, Math.max(18, current * (event.deltaY > 0 ? 0.9 : 1.11)));
      const time = Math.max(0, laneX) / current;
      onPxPerSec(next);
      requestAnimationFrame(() => {
        scroll.scrollLeft = Math.max(0, time * next - viewportX);
      });
    };
    scroll.addEventListener("wheel", onWheel, { passive: false });
    return () => scroll.removeEventListener("wheel", onWheel);
  }, [onPxPerSec, playback]);

  useEffect(() => {
    let frame = 0;
    const tick = () => {
      const time = playback.current.getPlayhead();
      const x = time * playback.current.pxPerSec;
      if (headRef.current) headRef.current.style.transform = `translateX(${x}px)`;
      if (markRef.current) markRef.current.style.transform = `translateX(${x}px)`;
      const scroll = scrollRef.current;
      if (scroll && playback.current.playing && playback.current.follow) {
        const view = scroll.clientWidth;
        if (x > scroll.scrollLeft + view * 0.82 || x < scroll.scrollLeft + 24) {
          scroll.scrollLeft = Math.max(0, x - view * 0.22);
        }
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playback]);

  function sourceDuration(clip: Clip): number {
    if (clip.notes) return clip.offset + clip.duration + 32;
    return assets.get(clip.assetId)?.duration ?? clip.offset + clip.duration;
  }

  function beginMove(event: ReactPointerEvent, clip: Clip) {
    if (event.button !== 0) return;
    event.stopPropagation();
    event.preventDefault();
    const multi = event.shiftKey || event.metaKey || event.ctrlKey;
    if (multi) {
      onSelect(selection.includes(clip.id) ? selection.filter((id) => id !== clip.id) : [...selection, clip.id]);
      return;
    }
    onActive(clip.trackId);
    const ids = selection.includes(clip.id) ? selection : [clip.id];
    if (!selection.includes(clip.id)) onSelect(ids);
    const base = project;
    const origins = base.clips
      .filter((item) => ids.includes(item.id))
      .map((item) => ({
        id: item.id,
        start: item.start,
        trackIndex: Math.max(0, base.tracks.findIndex((track) => track.id === item.trackId)),
      }));
    drag(event, (dx, dy) => {
      const anchor = origins[0];
      if (!anchor) return base;
      const snapped = snapTime(anchor.start + dx / pxPerSec, base.bpm, snap);
      return moveClips(base, origins, snapped - anchor.start, Math.round(dy / LANE_H));
    });
  }

  function beginTrim(event: ReactPointerEvent, clip: Clip, edge: "start" | "end") {
    event.stopPropagation();
    event.preventDefault();
    onSelect([clip.id]);
    const base = project;
    const source = sourceDuration(clip);
    drag(event, (dx) => {
      const time =
        edge === "start" ? clip.start + dx / pxPerSec : clip.start + clip.duration + dx / pxPerSec;
      return trimClip(base, clip.id, edge, snapTime(time, base.bpm, snap), source);
    });
  }

  function beginFade(event: ReactPointerEvent, clip: Clip, edge: "in" | "out") {
    event.stopPropagation();
    event.preventDefault();
    onSelect([clip.id]);
    const base = project;
    drag(event, (dx) => {
      const seconds = edge === "in" ? clip.fadeIn + dx / pxPerSec : clip.fadeOut - dx / pxPerSec;
      return setFade(base, clip.id, edge, seconds);
    });
  }

  function drag(event: ReactPointerEvent, update: (dx: number, dy: number) => Project) {
    const node = event.currentTarget as HTMLElement;
    const originX = event.clientX;
    const originY = event.clientY;
    try {
      node.setPointerCapture(event.pointerId);
    } catch {
      /* The pointer can already be gone if the gesture was cancelled. */
    }
    let preview = project;
    let moved = false;
    const move = (ev: PointerEvent) => {
      const dx = ev.clientX - originX;
      const dy = ev.clientY - originY;
      if (!moved && Math.hypot(dx, dy) < 3) return;
      moved = true;
      playback.current.follow = false;
      preview = update(dx, dy);
      onPreview(preview);
    };
    const up = () => {
      node.removeEventListener("pointermove", move);
      node.removeEventListener("pointerup", up);
      node.removeEventListener("pointercancel", up);
      if (moved) onCommit(preview);
      else onPreview(null);
    };
    node.addEventListener("pointermove", move);
    node.addEventListener("pointerup", up);
    node.addEventListener("pointercancel", up);
  }

  function beginLanes(event: ReactPointerEvent) {
    if (event.button !== 0) return;
    const lanes = lanesRef.current;
    if (!lanes) return;
    const origin = localPoint(lanes, event.clientX, event.clientY);
    let moved = false;
    let box = { x: origin.x, y: origin.y, w: 0, h: 0 };
    const move = (ev: PointerEvent) => {
      const point = localPoint(lanes, ev.clientX, ev.clientY);
      if (Math.hypot(point.x - origin.x, point.y - origin.y) > 4) moved = true;
      box = {
        x: Math.min(origin.x, point.x),
        y: Math.min(origin.y, point.y),
        w: Math.abs(point.x - origin.x),
        h: Math.abs(point.y - origin.y),
      };
      setMarquee(moved ? box : null);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      setMarquee(null);
      if (!moved) {
        onSelect([]);
        onSeek(Math.max(0, origin.x / pxPerSec));
        return;
      }
      onSelect(project.clips.filter((clip) => intersects(project, clip, box, pxPerSec)).map((clip) => clip.id));
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }

  function beginRuler(event: ReactPointerEvent) {
    if (event.button !== 0) return;
    if ((event.target as HTMLElement).closest(".pulse-loop, .loop-edge")) return;
    const ruler = event.currentTarget as HTMLElement;
    const scrub = (clientX: number) => {
      const x = localPoint(ruler, clientX, 0).x;
      onSeek(snapTime(Math.max(0, x / pxPerSec), project.bpm, snap));
    };
    scrub(event.clientX);
    const move = (ev: PointerEvent) => scrub(ev.clientX);
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }

  function beginLoop(event: ReactPointerEvent, mode: "move" | "start" | "end") {
    event.stopPropagation();
    event.preventDefault();
    const base = project.loop;
    const originX = event.clientX;
    let region = base;
    const minSpan = beatLength(project.bpm);
    const move = (ev: PointerEvent) => {
      const dt = (ev.clientX - originX) / pxPerSec;
      if (mode === "move") {
        const span = base.end - base.start;
        const start = snapTime(Math.max(0, base.start + dt), project.bpm, snap);
        region = { start, end: start + span };
      } else if (mode === "start") {
        const start = snapTime(Math.max(0, base.start + dt), project.bpm, snap);
        region = { start: Math.min(start, base.end - minSpan), end: base.end };
      } else {
        const end = snapTime(base.end + dt, project.bpm, snap);
        region = { start: base.start, end: Math.max(end, base.start + minSpan) };
      }
      onPreview({ ...project, loop: region, loopOn: true });
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      onCommit({ ...project, loop: region, loopOn: true });
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }

  return (
    <div className="pulse-arrange">
      <div className="pulse-side">
        <div className="pulse-corner">Tracks</div>
        <div className="pulse-side-scroll" ref={sideRef}>
          <div className="pulse-headers">
            {project.tracks.map((track) => (
              <div
                key={track.id}
                className={`${dropTrack === track.id ? "pulse-head drop" : "pulse-head"}${activeTrackId === track.id ? " active" : ""}`}
                style={{ "--c": track.color } as CSSProperties}
                data-track-id={track.id}
                onPointerDown={() => onActive(track.id)}
              >
                <div className="pulse-head-row">
                  <input
                    type="text"
                    aria-label={`Track name ${track.name}`}
                    key={track.name}
                    defaultValue={track.name}
                    onFocus={() => onActive(track.id)}
                    onPointerDown={(event) => {
                      event.stopPropagation();
                      onActive(track.id);
                    }}
                    onBlur={(event) => {
                      const name = event.target.value.trim() || track.name;
                      if (name !== track.name) onCommit(setTrack(project, track.id, { name }));
                    }}
                  />
                  <div className="pulse-ms">
                    <button
                      type="button"
                      className={track.armed ? "arm on" : "arm"}
                      aria-pressed={track.armed}
                      aria-label={`Record arm ${track.name}`}
                      title={track.instrument ? "Record arm" : "Arm this track and give it an instrument"}
                      onClick={() => {
                        onActive(track.id);
                        const arming = !track.armed;
                        if (arming && !track.instrument) {
                          const instrument = inferInstrument(track.name) ?? "keys";
                          const label = INSTRUMENTS.find((item) => item.id === instrument)?.label ?? "Keys";
                          onCommit(setTrack(project, track.id, { armed: true, instrument }));
                          onNotice(`${track.name} is now ${label}.`);
                          return;
                        }
                        onCommit(setTrack(project, track.id, { armed: arming }));
                      }}
                    >R</button>
                    <button type="button" className={track.mute ? "mute on" : "mute"} aria-pressed={track.mute} aria-label={`Mute ${track.name}`} onClick={() => onCommit(setTrack(project, track.id, { mute: !track.mute }))}>M</button>
                    <button type="button" className={track.solo ? "solo on" : "solo"} aria-pressed={track.solo} aria-label={`Solo ${track.name}`} onClick={() => onCommit(setTrack(project, track.id, { solo: !track.solo }))}>S</button>
                  </div>
                  <button type="button" className="pulse-remove" aria-label={`Remove ${track.name}`} onClick={() => onRemoveTrack(track.id)}>×</button>
                </div>
                <select
                  className="pulse-sound"
                  aria-label={`Sound for ${track.name}`}
                  value={track.instrument ?? "audio"}
                  onChange={(event) => {
                    onActive(track.id);
                    const value = event.target.value;
                    const instrument = value === "audio" ? null : (value as InstrumentId);
                    onCommit(setTrack(project, track.id, { instrument }));
                  }}
                >
                  <option value="audio">Audio track</option>
                  {INSTRUMENT_GROUPS.map((group) => (
                    <optgroup key={group.label} label={group.label}>
                      {group.items.map((item) => (
                        <option key={item.id} value={item.id}>{item.label}</option>
                      ))}
                    </optgroup>
                  ))}
                </select>
                <Fader label={`Volume ${track.name}`} min={0} max={1} step={0.01} value={track.volume} text={volumeDb(track.volume)} color={track.color} onChange={(volume) => onPreview(setTrack(project, track.id, { volume }))} onCommit={(volume) => onCommit(setTrack(project, track.id, { volume }))} />
                <Fader label={`Pan ${track.name}`} min={-1} max={1} step={0.01} value={track.pan} text={panText(track.pan)} color={track.color} onChange={(pan) => onPreview(setTrack(project, track.id, { pan }))} onCommit={(pan) => onCommit(setTrack(project, track.id, { pan }))} />
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="pulse-scroll" ref={scrollRef}>
        <div className="pulse-sheet" style={{ width: contentWidth }}>
          <div className="pulse-ruler" data-time="true" style={{ width: contentWidth }} onPointerDown={beginRuler}>
            {ticks.map((tick) => (
              <span key={`${tick.time}-${tick.major}`} className={tick.major ? "pulse-tick" : "pulse-tick sub"} style={{ left: tick.time * pxPerSec }}>{tick.label}</span>
            ))}
            {project.loopOn && (
              <div className="pulse-loop" style={{ left: project.loop.start * pxPerSec, width: Math.max(4, (project.loop.end - project.loop.start) * pxPerSec) }} onPointerDown={(event) => beginLoop(event, "move")}>
                <button type="button" className="loop-edge start" aria-label="Loop start" onPointerDown={(event) => beginLoop(event, "start")} />
                <button type="button" className="loop-edge end" aria-label="Loop end" onPointerDown={(event) => beginLoop(event, "end")} />
              </div>
            )}
            <div className="pulse-mark" ref={markRef} />
          </div>
          <div className="pulse-lanes" data-time="true" ref={lanesRef} style={{ width: contentWidth }} onPointerDown={beginLanes}>
            {project.loopOn && (
              <div className="pulse-loop-lane" style={{ left: project.loop.start * pxPerSec, width: Math.max(4, (project.loop.end - project.loop.start) * pxPerSec), height: Math.max(LANE_H, project.tracks.length * LANE_H) }} />
            )}
            {project.tracks.map((track) => (
              <div key={track.id} className={dropTrack === track.id ? "pulse-lane drop" : "pulse-lane"} data-track-id={track.id} style={{ ["--beat" as string]: `${beat * pxPerSec}px`, ["--bar" as string]: `${bar * pxPerSec}px` }}>
                {project.clips.filter((clip) => clip.trackId === track.id).map((clip) => (
                  <ClipView key={clip.id} clip={clip} color={track.color} pxPerSec={pxPerSec} selected={selection.includes(clip.id)} asset={assets.get(clip.assetId)} splittable={Boolean(lyriaAsset(project, clip))} splitting={splittingId === clip.id} splitBusy={splittingId !== null} onSplit={() => onSplit(clip.id)} onMove={beginMove} onTrim={beginTrim} onFade={beginFade} onEdit={() => onEditMidi(clip.id)} />
                ))}
              </div>
            ))}
            {!project.clips.length && (
              <div className="pulse-empty">
                <b>Drop audio to start a mix</b>
                WAV, MP3, M4A, and anything else Chrome can decode. Drop on a track, or use Import.
              </div>
            )}
            <div className="pulse-playhead" ref={headRef} style={{ height: Math.max(LANE_H, project.tracks.length * LANE_H) }} />
            {marquee && <div className="pulse-marquee" style={{ left: marquee.x, top: marquee.y, width: marquee.w, height: marquee.h }} />}
          </div>
        </div>
      </div>
    </div>
  );
}

function Fader({
  label,
  min,
  max,
  step,
  value,
  text,
  color,
  onChange,
  onCommit,
}: {
  label: string;
  min: number;
  max: number;
  step: number;
  value: number;
  text: string;
  color: string;
  onChange: (value: number) => void;
  onCommit: (value: number) => void;
}) {
  const dragging = useRef(false);
  return (
    <label className="pulse-fader" style={{ ["--c" as string]: color }}>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-label={label}
        aria-valuetext={text}
        onPointerDown={() => {
          dragging.current = true;
        }}
        onChange={(event) => onChange(Number(event.target.value))}
        onPointerUp={(event) => {
          dragging.current = false;
          onCommit(Number(event.currentTarget.value));
        }}
        onKeyUp={(event) => onCommit(Number(event.currentTarget.value))}
        onBlur={(event) => {
          if (!dragging.current) onCommit(Number(event.currentTarget.value));
        }}
      />
      <em>{text}</em>
    </label>
  );
}

function ClipView({
  clip,
  color,
  pxPerSec,
  selected,
  asset,
  splittable,
  splitting,
  splitBusy,
  onSplit,
  onMove,
  onTrim,
  onFade,
  onEdit,
}: {
  clip: Clip;
  color: string;
  pxPerSec: number;
  selected: boolean;
  asset?: Asset;
  splittable: boolean;
  splitting: boolean;
  splitBusy: boolean;
  onSplit: () => void;
  onMove: (event: ReactPointerEvent, clip: Clip) => void;
  onTrim: (event: ReactPointerEvent, clip: Clip, edge: "start" | "end") => void;
  onFade: (event: ReactPointerEvent, clip: Clip, edge: "in" | "out") => void;
  onEdit: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const width = Math.max(8, clip.duration * pxPerSec);
  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !asset) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const cssHeight = canvas.clientHeight || 68;
    canvas.width = Math.min(4096, Math.max(2, Math.floor(width * dpr)));
    canvas.height = Math.max(2, Math.floor(cssHeight * dpr));
    drawWaveform(canvas, asset.peaks, asset.sampleRate, clip.offset, clip.duration);
  }, [asset, clip.offset, clip.duration, width]);
  const fadeIn = clip.duration > 0 ? (clip.fadeIn / clip.duration) * 100 : 0;
  const fadeOut = clip.duration > 0 ? (clip.fadeOut / clip.duration) * 100 : 0;
  return (
    <div
      className={`${selected ? "pulse-clip on" : "pulse-clip"}${clip.muted ? " muted" : ""}`}
      style={{ left: clip.start * pxPerSec, width, ["--c" as string]: color }}
      onPointerDown={(event) => onMove(event, clip)}
      onDoubleClick={(event) => {
        if (!clip.notes) return;
        event.stopPropagation();
        onEdit();
      }}
    >
      {clip.notes ? (
        <span className="pulse-midi" aria-hidden="true">
          {clip.notes.slice(0, 80).map((note) => (
            <i
              key={note.id}
              style={{
                left: `${(note.start / clip.duration) * 100}%`,
                width: `${Math.max(1.5, (note.duration / clip.duration) * 100)}%`,
                bottom: `${((Math.min(84, Math.max(36, note.pitch)) - 36) / 48) * 78 + 8}%`,
                opacity: 0.4 + note.velocity * 0.6,
              }}
            />
          ))}
        </span>
      ) : (
        <canvas ref={canvasRef} aria-hidden="true" />
      )}
      {fadeIn > 0.4 && <span className="pulse-veil in" style={{ width: `${fadeIn}%` }} />}
      {fadeOut > 0.4 && <span className="pulse-veil out" style={{ width: `${fadeOut}%` }} />}
      {fadeIn > 0.4 && (
        <svg className="fade-curve in" viewBox="0 0 100 100" preserveAspectRatio="none" style={{ width: `${fadeIn}%` }} aria-hidden="true">
          <path d="M0 100 C 55 100 70 8 100 0" />
        </svg>
      )}
      {fadeOut > 0.4 && (
        <svg className="fade-curve out" viewBox="0 0 100 100" preserveAspectRatio="none" style={{ width: `${fadeOut}%` }} aria-hidden="true">
          <path d="M0 0 C 30 8 45 100 100 100" />
        </svg>
      )}
      <span className="pulse-clip-name">{clip.muted ? `${clip.name} · muted` : clip.name}</span>
      {splittable && (
        <button
          type="button"
          className="pulse-split"
          disabled={splitBusy}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => {
            event.stopPropagation();
            onSplit();
          }}
        >
          {splitting ? "Splitting…" : "Split into tracks"}
        </button>
      )}
      <button type="button" className="pulse-handle fade in" aria-label={`Fade in ${clip.name}`} style={{ left: `max(3px, calc(${fadeIn}% - 8px))` }} onPointerDown={(event) => onFade(event, clip, "in")} />
      <button type="button" className="pulse-handle fade out" aria-label={`Fade out ${clip.name}`} style={{ right: `max(3px, calc(${fadeOut}% - 8px))` }} onPointerDown={(event) => onFade(event, clip, "out")} />
      <button type="button" className="pulse-handle trim in" aria-label={`Trim start of ${clip.name}`} onPointerDown={(event) => onTrim(event, clip, "start")} />
      <button type="button" className="pulse-handle trim out" aria-label={`Trim end of ${clip.name}`} onPointerDown={(event) => onTrim(event, clip, "end")} />
    </div>
  );
}

function buildTicks(bpm: number, width: number, pxPerSec: number) {
  const beat = beatLength(bpm);
  const bar = barLength(bpm);
  const barPx = bar * pxPerSec;
  const step = barPx > 90 ? 1 : barPx > 48 ? 2 : barPx > 24 ? 4 : 8;
  const seconds = width / pxPerSec;
  const items: { time: number; label?: string; major: boolean }[] = [];
  const bars = Math.ceil(seconds / bar);
  for (let index = 0; index <= bars; index++) {
    const time = index * bar;
    items.push({ time, major: true, label: index % step === 0 ? String(index + 1) : undefined });
    if (barPx > 72) {
      for (let stepIndex = 1; stepIndex < BEATS_PER_BAR; stepIndex++) {
        items.push({ time: time + stepIndex * beat, major: false });
      }
    }
  }
  return items;
}

function localPoint(node: HTMLElement, clientX: number, clientY: number) {
  const rect = node.getBoundingClientRect();
  return { x: clientX - rect.left, y: clientY - rect.top };
}

function intersects(
  project: Project,
  clip: Clip,
  box: { x: number; y: number; w: number; h: number },
  pxPerSec: number,
) {
  const row = project.tracks.findIndex((track) => track.id === clip.trackId);
  if (row < 0) return false;
  const x = clip.start * pxPerSec;
  const width = clip.duration * pxPerSec;
  const y = row * LANE_H;
  return x < box.x + box.w && x + width > box.x && y < box.y + box.h && y + LANE_H > box.y;
}

function panText(pan: number): string {
  if (Math.abs(pan) < 0.05) return "Center";
  return pan < 0 ? `L ${Math.round(-pan * 100)}` : `R ${Math.round(pan * 100)}`;
}
