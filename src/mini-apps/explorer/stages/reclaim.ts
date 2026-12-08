import { ANCHOR } from "../world";
import { registerStage } from "./registry";

registerStage({
  id: "reclaim",
  order: 5,
  preferCutaway: false,
  tools: ["cutaway"],
  camera: { position: [-24, 18, 22], target: [-8, 1, -8] },
  features: {
    regions: 0.18,
    lease: 0.12,
    seismic: 0,
    cores: 0,
    pad: 0.28,
    clear: 5,
    rig: 0,
    wells: "faint",
    liner: 0,
    wellheads: 0.35,
    plant: 0.7,
    reclaim: 1,
    chamber: 0,
  },
  hotspots: [
    { id: "steam-plant", position: ANCHOR["steam-plant"] },
    { id: "water", position: ANCHOR.water },
    { id: "land", position: ANCHOR.land },
  ],
});
