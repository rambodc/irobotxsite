import type { ToolContext } from "../types";

export function CutawayTool({ state, patch }: ToolContext) {
  return (
    <button
      type="button"
      className="ex-tool"
      aria-pressed={state.cutaway}
      onClick={() => patch({ cutaway: !state.cutaway })}
    >
      {state.cutaway ? "Hide underground" : "Show underground"}
    </button>
  );
}
