import { ANCHOR } from "../world";
import { registerStage } from "./registry";

registerStage({
  id: "drill",
  order: 2,
  preferCutaway: true,
  tools: ["cutaway", "drill"],
  camera: { position: [80, 36, 130], target: [12, 10, 0] },
  features: {
    regions: 0,
    lease: 0.35,
    seismic: 0.15,
    cores: 0.25,
    pad: 1,
    clear: 16,
    rig: 1,
    wells: "drill",
    liner: 0,
    wellheads: 0,
    plant: 0,
    reclaim: 0,
    chamber: 0,
  },
  hotspots: [
    { id: "rig", position: ANCHOR.rig },
    { id: "well-pair", position: ANCHOR["well-pair"], underground: true },
    { id: "layers", position: ANCHOR.layers, underground: true },
  ],
});
