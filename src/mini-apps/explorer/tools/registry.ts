import type { ToolContext, ToolId } from "../types";
import type { ComponentType } from "react";

export type ExplorerTool = {
  id: ToolId;
  Component: ComponentType<ToolContext>;
};

const tools: ExplorerTool[] = [];

/** Register a tool control. List its id on each stage that should show it. */
export function registerTool(tool: ExplorerTool) {
  if (tools.some((item) => item.id === tool.id)) {
    throw new Error(`Explorer tool "${tool.id}" is already registered.`);
  }
  tools.push(tool);
}

export function toolsFor(ids: readonly ToolId[]) {
  return ids.map((id) => tools.find((tool) => tool.id === id)).filter((tool): tool is ExplorerTool => !!tool);
}
