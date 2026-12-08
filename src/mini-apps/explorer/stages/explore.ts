import { ANCHOR } from "../world";
import { registerStage } from "./registry";

registerStage({
  id: "explore",
  order: 1,
  preferCutaway: false,
  tools: ["cutaway"],
  camera: { position: [220, 90, 240], target: [70, 0, 0] },
  features: {
    regions: 0.22,
    lease: 1,
    seismic: 1,
    cores: 1,
    pad: 0.72,
    clear: 15,
    rig: 0,
    wells: "off",
    liner: 0,
    wellheads: 0,
    plant: 0,
    reclaim: 0,
    chamber: 0,
  },
  hotspots: [
    { id: "seismic", position: ANCHOR.seismic },
    { id: "core", position: ANCHOR.core },
    { id: "pad", position: ANCHOR.pad },
  ],
});
