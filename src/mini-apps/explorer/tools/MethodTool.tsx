import { METHOD_IDS, METHOD_LABELS, type ToolContext } from "../types";

export function MethodTool({ state, patch }: ToolContext) {
  return (
    <div className="ex-methods" role="group" aria-label="Recovery method">
      {METHOD_IDS.map((id) => (
        <button
          key={id}
          type="button"
          aria-pressed={state.method === id}
          onClick={() => patch({ method: id })}
        >
          {METHOD_LABELS[id]}
        </button>
      ))}
    </div>
  );
}
