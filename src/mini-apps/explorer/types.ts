/** Shared types for the Oil Sands Well Explorer. Stage modules and tools plug in through these shapes. */

export const STAGE_IDS = ["land", "explore", "drill", "complete", "produce", "reclaim"] as const;
export type StageId = (typeof STAGE_IDS)[number];

export const METHOD_IDS = ["steam", "solvent", "css", "electric"] as const;
export type MethodId = (typeof METHOD_IDS)[number];

export const METHOD_LABELS: Record<MethodId, string> = {
  steam: "Steam",
  solvent: "Steam + solvent",
  css: "CSS",
  electric: "Electric heating",
};

export const TOOL_IDS = ["cutaway", "drill", "flow", "timeline", "method"] as const;
export type ToolId = (typeof TOOL_IDS)[number];

export type HotspotCopy = { id: string; title: string; body: string };

export type StageCopy = {
  title: string;
  kicker: string;
  caption: string;
  detail: string;
  steps: string[];
  hotspots: HotspotCopy[];
  methods?: Partial<Record<MethodId, string>>;
};

export type ExplorerContent = Record<StageId, StageCopy>;

export type CameraPose = {
  position: [number, number, number];
  target: [number, number, number];
};

export type HotspotAnchor = {
  id: string;
  position: [number, number, number];
  /** Hidden while the underground cutaway is off. */
  underground?: boolean;
  /** Only shown from regional altitude, not once the camera is on the pad. */
  high?: boolean;
};

/**
 * What the shared world draws. Strengths are 0–1.
 * A new stage that fits these flags does not need a scene change.
 */
export type StageFeatures = {
  regions: number;
  lease: number;
  seismic: number;
  cores: number;
  pad: number;
  /** Mature trees inside this radius are hidden. */
  clear: number;
  rig: number;
  wells: "off" | "drill" | "full" | "faint";
  liner: number;
  wellheads: number;
  plant: number;
  reclaim: number;
  chamber: number;
};

export type StageModule = {
  id: StageId;
  order: number;
  camera: CameraPose;
  preferCutaway: boolean;
  tools: readonly ToolId[];
  hotspots: readonly HotspotAnchor[];
  features: StageFeatures;
};

export type ExplorerState = {
  stage: StageId;
  paused: boolean;
  cutaway: boolean;
  method: MethodId;
  year: number;
  drill: number;
  steer: number;
  flowOn: boolean;
  notes: string;
};

export type ToolContext = {
  state: ExplorerState;
  holding: boolean;
  setHolding: (holding: boolean) => void;
  patch: (partial: Partial<ExplorerState>) => void;
};
