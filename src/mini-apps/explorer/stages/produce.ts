import { ANCHOR } from "../world";
import { registerStage } from "./registry";

registerStage({
  id: "produce",
  order: 4,
  preferCutaway: true,
  tools: ["cutaway", "flow", "timeline", "method"],
  camera: { position: [8, 4, 26], target: [16, -9, -2] },
  features: {
    regions: 0,
    lease: 0.2,
    seismic: 0,
    cores: 0,
    pad: 1,
    clear: 16,
    rig: 0,
    wells: "full",
    liner: 0.65,
    wellheads: 1,
    plant: 0.85,
    reclaim: 0,
    chamber: 1,
  },
  hotspots: [
    { id: "chamber", position: ANCHOR.chamber, underground: true },
    { id: "injector", position: ANCHOR.injector, underground: true },
    { id: "producer", position: ANCHOR.producer, underground: true },
  ],
});
