import type { ToolContext } from "../types";

export function TimelineTool({ state, patch }: ToolContext) {
  return (
    <label className="ex-slider">
      <span>Years</span>
      <input
        type="range"
        min={0}
        max={10}
        step={1}
        value={state.year}
        aria-valuetext={`Year ${state.year}`}
        onChange={(event) => patch({ year: Number(event.target.value) })}
      />
      <span className="ex-slider-value">Year {state.year}</span>
    </label>
  );
}
