import type { ToolContext } from "../types";
import { wellPhase } from "../world";

export function DrillTool({ state, holding, setHolding, patch }: ToolContext) {
  const done = state.drill >= 0.995;
  return (
    <div className="ex-tool-stack">
      <p className="ex-tool-readout">{wellPhase(state.drill)}</p>
      <button
        type="button"
        className="ex-tool ex-tool-primary"
        aria-pressed={holding}
        disabled={done}
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId);
          setHolding(true);
        }}
        onPointerUp={() => setHolding(false)}
        onPointerCancel={() => setHolding(false)}
      >
        {done ? "Pair drilled" : holding ? "Drilling…" : "Hold to drill"}
      </button>
      <div className="ex-steer" role="group" aria-label="Steer the horizontal section">
        <button type="button" onClick={() => patch({ steer: Math.max(-1, state.steer - 0.25) })}>
          Steer left
        </button>
        <button type="button" onClick={() => patch({ steer: Math.min(1, state.steer + 0.25) })}>
          Steer right
        </button>
      </div>
      <button type="button" className="ex-tool" onClick={() => patch({ drill: 0, steer: 0 })}>
        Reset the pair
      </button>
    </div>
  );
}
