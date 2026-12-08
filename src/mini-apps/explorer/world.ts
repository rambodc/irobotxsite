/**
 * Visual-world constants shared by stage modules and the scene.
 * No three.js imports here, so the shell can load this without the 3D bundle.
 *
 * The injector sits 1.7 world units above the producer. That gap stands in for
 * the roughly 5 metres between a SAGD pair; it is exaggerated so the two wells
 * stay readable. Nothing in this file is a measured depth or distance.
 */

export type WellId = "producer" | "injector";

export const PRODUCER_Y = -12.2;
export const INJECTOR_Y = -10.5;
export const BUILD_X = 8;
export const LATERAL = 30;
export const KICKOFF_LIFT = 5.2;

export const REGIONS = [
  { id: "athabasca", label: "Athabasca", x: 2, z: -12, rx: 22, rz: 15, color: "#e2c16a" },
  { id: "cold-lake", label: "Cold Lake", x: 34, z: 6, rx: 9, rz: 7, color: "#8eb7ea" },
  { id: "peace-river", label: "Peace River", x: -34, z: 2, rx: 8.5, rz: 6.5, color: "#8fce9e" },
] as const;

export const LEASE: readonly [number, number][] = [
  [-16, -12],
  [-8, -18],
  [12, -16],
  [22, -8],
  [18, 6],
  [4, 12],
  [-12, 8],
  [-18, -2],
];

export const SEISMIC: readonly { z: number; x0: number; x1: number }[] = [
  { z: -14, x0: -20, x1: 24 },
  { z: -8, x0: -18, x1: 26 },
  { z: -2, x0: -16, x1: 22 },
  { z: 4, x0: -14, x1: 16 },
];

export const CORES: readonly [number, number][] = [
  [7, -4],
  [-5, -9],
];

/** Label anchors. Keep these aligned with fallback.json hotspot ids. */
export const SPOT = {
  athabasca: [2, 3.5, -12],
  "cold-lake": [34, 3.2, 6],
  "peace-river": [-34, 3.2, 2],
  lease: [14, 2.2, 2],
  seismic: [-6, 1.6, -8],
  core: [7, 2.2, -4],
  pad: [0, 1.6, -2],
  rig: [1.2, 11, -2.2],
  "well-pair": [18, -11.2, -0.6],
  layers: [-4, -7.2, 0.4],
  liner: [26, -12.2, -0.6],
  wellhead: [0.2, 2.4, -2.1],
  chamber: [20, -11.2, -0.5],
  producer: [32, -12.2, -0.7],
  injector: [32, -10.5, -0.7],
  "steam-plant": [-18, 5.5, -14],
  water: [-10, 3.2, -16],
  land: [-8, 2.4, 2],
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

function smoothstep(t: number) {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
}

/** Ground height. `pad` 0–1 flattens a gravel workspace around the rig. */
export function terrainHeight(x: number, z: number, pad: number) {
  const hills =
    Math.sin(x * 0.08) * Math.cos(z * 0.07) * 1.25 +
    Math.sin(x * 0.03 + z * 0.045) * 0.8 +
    Math.cos(z * 0.12 + x * 0.01) * 0.28;
  const distance = Math.hypot(x, z + 2);
  const flat = smoothstep(1 - clamp((distance - 8) / 9, 0, 1));
  return hills * (1 - flat * pad) + flat * pad * 0.05;
}

/**
 * Both wells share one parameter t in 0–1: vertical, build, then horizontal.
 * `steer` bends the lateral from -1 to 1.
 */
export function sampleWell(which: WellId, steer: number, steps = 72) {
  const yLat = which === "producer" ? PRODUCER_Y : INJECTOR_Y;
  const kick = yLat + KICKOFF_LIFT;
  const zHead = which === "producer" ? -2.55 : -1.65;
  const zLat = -0.65;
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
      z += bend * along * 4.2;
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
