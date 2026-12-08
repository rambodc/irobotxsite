import type { StageId, StageModule } from "../types";

const stages: StageModule[] = [];

/** Register a stage module. Call this from the stage file, then import that file from stages/index.ts. */
export function registerStage(stage: StageModule) {
  if (stages.some((item) => item.id === stage.id)) {
    throw new Error(`Explorer stage "${stage.id}" is already registered.`);
  }
  stages.push(stage);
}

export function stagesInOrder() {
  return [...stages].sort((a, b) => a.order - b.order);
}

export function stageById(id: StageId) {
  const stage = stages.find((item) => item.id === id);
  if (!stage) throw new Error(`Unknown explorer stage "${id}".`);
  return stage;
}
