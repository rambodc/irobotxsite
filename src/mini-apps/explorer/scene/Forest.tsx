import { useLayoutEffect, useMemo, useRef } from "react";
import { Color, ConeGeometry, CylinderGeometry, InstancedMesh, MeshStandardMaterial, Object3D } from "three";
import { PAD } from "../world";
import { CUT, NO_CUT } from "./clip";

type Spot = { x: number; z: number; height: number; radius: number; rot: number; shade: number; young: boolean };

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
    const keepClear = pad > 0.35 || clear > 0;
    for (const spot of spots) {
      const onPad =
        Math.abs(spot.x - PAD.cx) < PAD.length / 2 + 15 && Math.abs(spot.z) < PAD.width / 2 + 12;
      if (spot.young) {
        if (reclaim < 0.5) continue;
      } else if (keepClear && onPad) continue;
      dummy.position.set(spot.x, spot.height / 2, spot.z);
      dummy.rotation.set(0, spot.rot, 0);
      dummy.scale.set(spot.radius, spot.height, spot.radius);
      dummy.updateMatrix();
      crowns.setMatrixAt(count, dummy.matrix);
      dummy.position.set(spot.x, 1.1, spot.z);
      dummy.scale.set(0.22, 2.2, 0.22);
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
  while (spots.length < 120 && guard < 5000) {
    guard += 1;
    const x = PAD.cx + (rand() * 2 - 1) * 460;
    const z = (rand() * 2 - 1) * 400;
    if (Math.hypot(x - PAD.cx, z) < 100) continue;
    if (Math.hypot(x - PAD.cx, z) > 480) continue;
    spots.push({
      x,
      z,
      height: 15 + rand() * 10,
      radius: 2 + rand(),
      rot: rand() * Math.PI,
      shade: rand(),
      young: false,
    });
  }
  for (let i = 0; i < 22; i++) {
    spots.push({
      x: PAD.cx - 40 + rand() * 120,
      z: -40 + rand() * 80,
      height: 5 + rand() * 4,
      radius: 1.1,
      rot: rand() * Math.PI,
      shade: 0.7,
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
