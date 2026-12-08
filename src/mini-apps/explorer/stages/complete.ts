import { ANCHOR } from "../world";
import { registerStage } from "./registry";

registerStage({
  id: "complete",
  order: 3,
  preferCutaway: true,
  tools: ["cutaway"],
  camera: { position: [4, 8, 22], target: [6, -3, -2] },
  features: {
    regions: 0,
    lease: 0.25,
    seismic: 0,
    cores: 0,
    pad: 1,
    clear: 16,
    rig: 0,
    wells: "full",
    liner: 1,
    wellheads: 1,
    plant: 0,
    reclaim: 0,
    chamber: 0,
  },
  hotspots: [
    { id: "liner", position: ANCHOR.liner, underground: true },
    { id: "wellhead", position: ANCHOR.wellhead },
  ],
});
