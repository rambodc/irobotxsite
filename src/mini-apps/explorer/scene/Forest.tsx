import { useLayoutEffect, useMemo, useRef } from "react";
import { Color, ConeGeometry, CylinderGeometry, InstancedMesh, MeshStandardMaterial, Object3D } from "three";
import { terrainHeight } from "../world";
import { CUT, NO_CUT } from "./clip";

type Spot = { x: number; z: number; scale: number; rot: number; shade: number; young: boolean };

export function Forest({
  pad,
  clear,
  reclaim,
  cutaway,
}: {
  pad: number;
  clear: number;
  reclaim: number;
  cutaway: boolean;
}) {
  const spots = useMemo(() => buildSpots(), []);
  const crown = useRef<InstancedMesh>(null);
  const trunks = useRef<InstancedMesh>(null);
  const cone = useMemo(() => new ConeGeometry(1, 1, 6), []);
  const trunkGeo = useMemo(() => new CylinderGeometry(1, 1.15, 1, 5), []);
  const crownMat = useMemo(
    () => new MeshStandardMaterial({ color: "#ffffff", roughness: 1, metalness: 0 }),
    [],
  );
  const trunkMat = useMemo(
    () => new MeshStandardMaterial({ color: "#5a4332", roughness: 1, metalness: 0 }),
    [],
  );

  useLayoutEffect(() => {
    crownMat.clippingPlanes = cutaway ? CUT : NO_CUT;
    trunkMat.clippingPlanes = cutaway ? CUT : NO_CUT;
  }, [cutaway, crownMat, trunkMat]);

  useLayoutEffect(() => {
    const crowns = crown.current;
    const trunkMesh = trunks.current;
    if (!crowns || !trunkMesh) return;
    const dummy = new Object3D();
    const color = new Color();
    let count = 0;
    for (const spot of spots) {
      const distance = Math.hypot(spot.x, spot.z + 2);
      if (spot.young) {
        if (reclaim < 0.5 || distance > 12) continue;
      } else if (distance < clear) continue;
      const ground = terrainHeight(spot.x, spot.z, pad);
      const height = spot.young ? 1.55 : 2.2 + spot.scale * 2.1;
      const radius = spot.young ? 0.42 : 0.62 + spot.scale * 0.38;
      dummy.position.set(spot.x, ground + 0.42 + height / 2, spot.z);
      dummy.rotation.set(0, spot.rot, 0);
      dummy.scale.set(radius, height, radius);
      dummy.updateMatrix();
      crowns.setMatrixAt(count, dummy.matrix);
      dummy.position.set(spot.x, ground + 0.32, spot.z);
      dummy.scale.set(spot.young ? 0.1 : 0.14, spot.young ? 0.55 : 0.85, spot.young ? 0.1 : 0.16);
      dummy.updateMatrix();
      trunkMesh.setMatrixAt(count, dummy.matrix);
      color.set(spot.young ? "#86c56a" : "#1d3d28");
      color.offsetHSL(0, 0, (spot.shade - 0.5) * 0.12);
      crowns.setColorAt(count, color);
      count += 1;
    }
    crowns.count = count;
    trunkMesh.count = count;
    crowns.instanceMatrix.needsUpdate = true;
    trunkMesh.instanceMatrix.needsUpdate = true;
    if (crowns.instanceColor) crowns.instanceColor.needsUpdate = true;
  }, [clear, pad, reclaim, spots]);

  return (
    <group>
      <instancedMesh ref={crown} args={[cone, crownMat, spots.length]} frustumCulled={false} />
      <instancedMesh ref={trunks} args={[trunkGeo, trunkMat, spots.length]} frustumCulled={false} />
    </group>
  );
}

function buildSpots() {
  const rand = mulberry32(11);
  const spots: Spot[] = [];
  let guard = 0;
  while (spots.length < 150 && guard < 4000) {
    guard += 1;
    const x = (rand() * 2 - 1) * 52;
    const z = (rand() * 2 - 1) * 46;
    if (Math.hypot(x, z + 2) < 3.2) continue;
    spots.push({ x, z, scale: 0.55 + rand() * 0.7, rot: rand() * Math.PI, shade: rand(), young: false });
  }
  for (let i = 0; i < 28; i++) {
    const angle = rand() * Math.PI * 2;
    const radius = 2 + rand() * 9;
    spots.push({
      x: Math.cos(angle) * radius,
      z: -2 + Math.sin(angle) * radius,
      scale: 0.8,
      rot: rand() * Math.PI,
      shade: 0.6,
      young: true,
    });
  }
  return spots;
}

function mulberry32(seed: number) {
  let value = seed;
  return () => {
    value |= 0;
    value = (value + 0x6d2b79f5) | 0;
    let t = Math.imul(value ^ (value >>> 15), 1 | value);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
