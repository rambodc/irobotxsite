import { useEffect, useLayoutEffect, useRef } from "react";
import { Pause, Play, Square } from "lucide-react";
import { barLength, clampBpm, formatBars, formatClock, type Project } from "./model";
import type { Levels } from "./engine";

const BARS = [1, 2, 4, 8, 16];
const SEGMENTS = 28;

interface Props {
  project: Project;
  playing: boolean;
  getPlayhead: () => number;
  getLevels: () => Levels;
  onPlay: () => void;
  onStop: () => void;
  onToggleLoop: () => void;
  onLoopBars: (bars: number) => void;
  onBpm: (bpm: number) => void;
  recording: boolean;
  counting: number | null;
  metronome: boolean;
  onRecord: () => void;
  onMetronome: () => void;
}

export default function Transport({
  project,
  playing,
  getPlayhead,
  getLevels,
  onPlay,
  onStop,
  onToggleLoop,
  onLoopBars,
  onBpm,
  recording,
  counting,
  metronome,
  onRecord,
  onMetronome,
}: Props) {
  const clockRef = useRef<HTMLSpanElement>(null);
  const fracRef = useRef<HTMLElement>(null);
  const barRef = useRef<HTMLElement>(null);
  const meterRef = useRef<HTMLDivElement>(null);
  const dbRef = useRef<HTMLElement>(null);
  const loopBars = Math.round((project.loop.end - project.loop.start) / barLength(project.bpm));
  const readers = useRef({ getPlayhead, getLevels, bpm: project.bpm });
  useLayoutEffect(() => {
    readers.current = { getPlayhead, getLevels, bpm: project.bpm };
  });

  useEffect(() => {
    let frame = 0;
    const tick = () => {
      const { getPlayhead: readTime, getLevels: readLevels, bpm } = readers.current;
      const time = readTime();
      const clock = formatClock(time);
      if (clockRef.current) clockRef.current.textContent = clock.clock;
      if (fracRef.current) fracRef.current.textContent = clock.frac;
      if (barRef.current) barRef.current.textContent = formatBars(time, bpm);
      const { peak } = readLevels();
      const db = peak < 1e-4 ? -80 : 20 * Math.log10(peak);
      if (dbRef.current) dbRef.current.textContent = peak < 1e-4 ? "-inf dB" : `${db.toFixed(1)} dB`;
      const bars = meterRef.current?.querySelectorAll("i");
      bars?.forEach((bar, index) => {
        const threshold = -48 + (index / (SEGMENTS - 1)) * 48;
        const on = db >= threshold;
        bar.classList.toggle("on", on);
        bar.classList.toggle("hot", threshold > -6);
      });
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, []);

  return (
    <footer className="pulse-transport">
      <button type="button" className="pulse-stop" aria-label="Stop" onClick={onStop}>
        <Square size={12} fill="currentColor" />
      </button>
      <button type="button" className={recording ? "pulse-rec on" : "pulse-rec"} aria-pressed={recording} aria-label={recording ? "Stop recording" : "Record"} title="Records the armed instrument. If none is armed, the selected instrument is armed." onClick={onRecord}>
        <span />
      </button>
      <button type="button" className="pulse-play" aria-label={playing ? "Pause" : "Play"} onClick={onPlay}>
        {playing ? <Pause size={20} fill="currentColor" /> : <Play size={20} fill="currentColor" />}
      </button>
      <div className="pulse-time" aria-live="off">
        <span ref={clockRef}>00:00</span>
        <small ref={fracRef}>.000</small>
        {counting != null && <em className="pulse-count">Count {counting}</em>}
      </div>
      <div className="pulse-readout">
        <span>Bar</span>
        <b ref={barRef}>001.1.1</b>
      </div>
      <div className="pulse-readout">
        <span>Tempo</span>
        <b className="cy">
          <input
            className="pulse-bpm"
            aria-label="BPM"
            key={project.bpm}
            defaultValue={project.bpm}
            inputMode="decimal"
            onBlur={(event) => {
              const bpm = clampBpm(Number(event.target.value));
              event.currentTarget.value = String(bpm);
              onBpm(bpm);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") event.currentTarget.blur();
            }}
          />
        </b>
      </div>
      <div className="pulse-gap" />
      <div className="pulse-readout">
        <span>Loop</span>
        <button type="button" className={metronome ? "pulse-metro on" : "pulse-metro off"} aria-pressed={metronome} onClick={onMetronome}>
          {metronome ? "Click on" : "Click off"}
        </button>
        <div className="pulse-loops">
          <button type="button" className={project.loopOn ? "toggle on" : "toggle"} aria-pressed={project.loopOn} onClick={onToggleLoop}>
            {project.loopOn ? "On" : "Off"}
          </button>
          {BARS.map((bars) => (
            <button
              key={bars}
              type="button"
              className={project.loopOn && loopBars === bars ? "on" : ""}
              aria-pressed={project.loopOn && loopBars === bars}
              aria-label={`Loop ${bars} bars from the playhead`}
              onClick={() => onLoopBars(bars)}
            >
              {bars}
            </button>
          ))}
        </div>
      </div>
      <div className="pulse-gap" />
      <div className="pulse-meter-wrap">
        <small>
          Master · <b ref={dbRef}>-inf dB</b>
        </small>
        <div className="pulse-meter" ref={meterRef} aria-hidden="true">
          {Array.from({ length: SEGMENTS }, (_, index) => (
            <i key={index} />
          ))}
        </div>
      </div>
    </footer>
  );
}
