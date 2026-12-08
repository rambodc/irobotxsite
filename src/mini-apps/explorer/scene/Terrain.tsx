import { useEffect, useMemo } from "react";
import { BufferAttribute, Color, PlaneGeometry } from "three";
import { terrainHeight } from "../world";
import { CUT, NO_CUT } from "./clip";

export function Terrain({ pad, reclaim, cutaway }: { pad: number; reclaim: number; cutaway: boolean }) {
  const geometry = useMemo(() => buildTerrain(pad, reclaim), [pad, reclaim]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return (
    <mesh geometry={geometry} receiveShadow>
      <meshStandardMaterial
        vertexColors
        roughness={0.94}
        metalness={0.02}
        clippingPlanes={cutaway ? CUT : NO_CUT}
      />
    </mesh>
  );
}

function buildTerrain(pad: number, reclaim: number) {
  const geometry = new PlaneGeometry(120, 108, 64, 64);
  geometry.rotateX(-Math.PI / 2);
  const position = geometry.attributes.position;
  const colors = new Float32Array(position.count * 3);
  const low = new Color("#2c4a32");
  const high = new Color("#7d8b5c");
  const gravel = new Color("#8c8376");
  const muskeg = new Color("#3e5a48");
  const young = new Color("#6ea85a");
  const mix = new Color();
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i);
    const z = position.getZ(i);
    const height = terrainHeight(x, z, pad);
    position.setY(i, height);
    const distance = Math.hypot(x, z + 2);
    const padMix = pad * (1 - clamp01((distance - 7) / 6));
    mix.copy(low).lerp(high, clamp01(height / 1.8 + 0.35));
    if (height < 0.2) mix.lerp(muskeg, 0.45);
    mix.lerp(gravel, padMix);
    mix.lerp(young, reclaim * padMix * 0.85);
    colors[i * 3] = mix.r;
    colors[i * 3 + 1] = mix.g;
    colors[i * 3 + 2] = mix.b;
  }
  geometry.setAttribute("color", new BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return geometry;
}

function clamp01(value: number) {
  return Math.max(0, Math.min(1, value));
}
