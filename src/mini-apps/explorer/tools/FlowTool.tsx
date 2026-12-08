import { METHOD_LABELS, type ToolContext } from "../types";

const ON: Record<ToolContext["state"]["method"], string> = {
  steam: "Steam on",
  solvent: "Steam on",
  css: "Cycle running",
  electric: "Heat on",
};

const OFF: Record<ToolContext["state"]["method"], string> = {
  steam: "Turn on steam",
  solvent: "Turn on steam",
  css: "Start a cycle",
  electric: "Turn on heat",
};

export function FlowTool({ state, patch }: ToolContext) {
  const label = state.flowOn ? ON[state.method] : OFF[state.method];
  return (
    <button
      type="button"
      className={`ex-tool ex-tool-primary${state.flowOn ? " is-on" : ""}`}
      aria-pressed={state.flowOn}
      onClick={() => patch({ flowOn: !state.flowOn })}
    >
      {label}
      <span className="ex-tool-hint">{METHOD_LABELS[state.method]}</span>
    </button>
  );
}
