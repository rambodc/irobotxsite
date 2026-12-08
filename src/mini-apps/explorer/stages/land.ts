import { ANCHOR, REGIONS } from "../world";
import { registerStage } from "./registry";

registerStage({
  id: "land",
  order: 0,
  preferCutaway: false,
  tools: ["cutaway"],
  camera: { position: [280, 190, 340], target: [60, 0, 0] },
  features: {
    regions: 1,
    lease: 1,
    seismic: 0,
    cores: 0,
    pad: 0,
    clear: 0,
    rig: 0,
    wells: "off",
    liner: 0,
    wellheads: 0,
    plant: 0,
    reclaim: 0,
    chamber: 0,
  },
  hotspots: [
    ...REGIONS.map((region) => ({
      id: region.id,
      position: ANCHOR[region.id],
      high: true,
    })),
    { id: "lease", position: ANCHOR.lease },
  ],
});
