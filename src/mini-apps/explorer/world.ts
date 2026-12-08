/**
 * Scene constants in metres. 1 unit = 1 metre, shared with the satellite tiles.
 * No three.js imports here, so the shell can load this without the 3D bundle.
 *
 * Christina Lake SAGD pay is a few hundred metres down. The producer sits at
 * 400 m. The injector is 5 m above it. The horizontal run is 900 m.
 */

export type WellId = "producer" | "injector";

export const PRODUCER_Y = -400;
export const INJECTOR_Y = -395;
export const BUILD_X = 250;
export const LATERAL = 900;
export const KICKOFF_LIFT = 250;
export const PAD = { cx: 60, length: 200, width: 150 };

export const REGIONS = [
  { id: "athabasca", label: "Athabasca", x: 2, z: -12, rx: 22, rz: 15, color: "#e2c16a" },
  { id: "cold-lake", label: "Cold Lake", x: 34, z: 6, rx: 9, rz: 7, color: "#8eb7ea" },
  { id: "peace-river", label: "Peace River", x: -34, z: 2, rx: 8.5, rz: 6.5, color: "#8fce9e" },
] as const;

export const LEASE: readonly [number, number][] = [
  [-90, -140],
  [220, -160],
  [260, 30],
  [190, 170],
  [-50, 160],
  [-140, 10],
];

export const SEISMIC: readonly { z: number; x0: number; x1: number }[] = [
  { z: -180, x0: -120, x1: 300 },
  { z: -30, x0: -60, x1: 340 },
  { z: 110, x0: -80, x1: 280 },
];

export const CORES: readonly [number, number][] = [
  [140, -170],
  [30, 190],
];

/** Label anchors, in metres. Keep these aligned with fallback.json hotspot ids. */
export const SPOT = {
  athabasca: [0, 40, -18000],
  "cold-lake": [42000, 40, 28000],
  "peace-river": [-90000, 40, -15000],
  lease: [80, 12, 30],
  seismic: [40, 8, -180],
  core: [140, 10, -170],
  pad: [60, 8, 0],
  rig: [8, 28, 6],
  "well-pair": [700, -397, 0],
  layers: [200, -200, 8],
  liner: [700, -400, 0],
  wellhead: [4, 4, 0],
  chamber: [650, -390, 0],
  producer: [1000, -400, 0],
  injector: [1000, -395, 0],
  "steam-plant": [-95, 16, -50],
  water: [-70, 8, -70],
  land: [40, 6, 90],
} as const satisfies Record<string, readonly [number, number, number]>;

function at(id: keyof typeof SPOT): [number, number, number] {
  const [x, y, z] = SPOT[id];
  return [x, y, z];
}

export const ANCHOR = {
  athabasca: at("athabasca"),
  "cold-lake": at("cold-lake"),
  "peace-river": at("peace-river"),
  lease: at("lease"),
  seismic: at("seismic"),
  core: at("core"),
  pad: at("pad"),
  rig: at("rig"),
  "well-pair": at("well-pair"),
  layers: at("layers"),
  liner: at("liner"),
  wellhead: at("wellhead"),
  chamber: at("chamber"),
  producer: at("producer"),
  injector: at("injector"),
  "steam-plant": at("steam-plant"),
  water: at("water"),
  land: at("land"),
} as const;

export function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

/** The satellite photo is the ground, so surface gear sits at y = 0. */
export function terrainHeight(x: number, z: number, pad: number) {
  return Number.isFinite(x + z + pad) ? 0 : 0;
}

/**
 * Both wells share one parameter t in 0–1: vertical, build, then horizontal.
 * `steer` bends the lateral from -1 to 1.
 */
export function sampleWell(which: WellId, steer: number, steps = 72) {
  const yLat = which === "producer" ? PRODUCER_Y : INJECTOR_Y;
  const kick = yLat + KICKOFF_LIFT;
  const zHead = which === "producer" ? -4 : 4;
  const zLat = 0;
  const bend = clamp(steer, -1, 1);
  const out = new Float32Array(steps * 3);
  for (let i = 0; i < steps; i++) {
    const t = i / (steps - 1);
    let x = 0;
    let y = 0;
    let z = zHead + (zLat - zHead) * Math.min(1, t / 0.56);
    if (t < 0.36) {
      y = kick * (t / 0.36);
    } else if (t < 0.56) {
      const angle = ((t - 0.36) / 0.2) * Math.PI * 0.5;
      x = BUILD_X * (1 - Math.cos(angle));
      y = kick + (yLat - kick) * Math.sin(angle);
    } else {
      const along = (t - 0.56) / 0.44;
      x = BUILD_X + LATERAL * along;
      y = yLat;
      z += bend * along * 40;
    }
    out[i * 3] = x;
    out[i * 3 + 1] = y;
    out[i * 3 + 2] = z;
  }
  return out;
}

export function wellPhase(drill: number) {
  const t = clamp(drill, 0, 1);
  if (t <= 0.01) return "Ready to drill";
  if (t < 0.36) return "Vertical section";
  if (t < 0.56) return "Building the curve";
  if (t < 0.995) return "Horizontal section";
  return "Pair drilled";
}
