import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import {
  BufferGeometry,
  Line,
  LineBasicMaterial,
  Mesh,
  Shape,
  ShapeGeometry,
  Vector2,
  Vector3,
} from "three";
import type { StageFeatures } from "../types";
import { CORES, LEASE, REGIONS, SEISMIC, terrainHeight } from "../world";
import { useSurfaceMaps } from "./maps";

export function Surface({ features, flowOn }: { features: StageFeatures; flowOn: boolean }) {
  return (
    <group>
      <Regions strength={features.regions} />
      <Lease strength={features.lease} pad={features.pad} />
      <Muskeg />
      <Rocks pad={features.pad} />
      <Pad strength={features.pad} reclaim={features.reclaim} />
      <Seismic strength={features.seismic} pad={features.pad} />
      <Cores strength={features.cores} pad={features.pad} />
      {features.rig > 0.2 && <Rig />}
      {features.wellheads > 0.2 && <Flowlines />}
      {features.plant > 0.05 && <Plant strength={features.plant} flowOn={flowOn} />}
    </group>
  );
}

function Regions({ strength }: { strength: number }) {
  if (strength < 0.04) return null;
  return (
    <group>
      {REGIONS.map((region) => (
        <mesh
          key={region.id}
          position={[region.x, 1.35, region.z]}
          rotation={[-Math.PI / 2, 0, 0]}
          scale={[region.rx, region.rz, 1]}
        >
          <circleGeometry args={[1, 40]} />
          <meshBasicMaterial color={region.color} transparent opacity={0.34 * strength} depthWrite={false} />
        </mesh>
      ))}
    </group>
  );
}

function Lease({ strength, pad }: { strength: number; pad: number }) {
  const outline = useMemo(() => {
    const points = LEASE.map(([x, z]) => new Vector3(x, terrainHeight(x, z, pad) + 0.28, z));
    points.push(points[0].clone());
    const geometry = new BufferGeometry().setFromPoints(points);
    const material = new LineBasicMaterial({ color: "#dfffc4", transparent: true, opacity: 0.95 });
    return new Line(geometry, material);
  }, [pad]);
  const fill = useMemo(() => new ShapeGeometry(new Shape(LEASE.map(([x, z]) => new Vector2(x, z)))), []);
  useEffect(
    () => () => {
      outline.geometry.dispose();
      (outline.material as LineBasicMaterial).dispose();
      fill.dispose();
    },
    [outline, fill],
  );
  if (strength < 0.04) return null;
  return (
    <group>
      <primitive object={outline} />
      <mesh geometry={fill} rotation={[-Math.PI / 2, 0, 0]} position={[0, 1.05, 0]}>
        <meshBasicMaterial color="#c6f5a4" transparent opacity={0.16 * strength} depthWrite={false} />
      </mesh>
    </group>
  );
}

function Muskeg() {
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[-36, 0.12, -24]} scale={[7, 4.5, 1]}>
      <circleGeometry args={[1, 20]} />
      <meshStandardMaterial color="#1c3c44" roughness={0.4} metalness={0.05} transparent opacity={0.85} />
    </mesh>
  );
}

function Rocks({ pad }: { pad: number }) {
  const rocks: [number, number, number][] = [
    [-24, -20, 0.7],
    [28, -18, 0.55],
    [-30, 12, 0.8],
    [22, 16, 0.45],
    [36, -2, 0.6],
    [-14, 20, 0.5],
  ];
  return (
    <group>
      {rocks.map(([x, z, scale]) => (
        <mesh key={`${x}-${z}`} position={[x, terrainHeight(x, z, pad) + scale * 0.35, z]} scale={scale}>
          <icosahedronGeometry args={[1, 0]} />
          <meshStandardMaterial color="#6c675f" roughness={0.92} />
        </mesh>
      ))}
    </group>
  );
}

function Pad({ strength, reclaim }: { strength: number; reclaim: number }) {
  if (strength < 0.04 && reclaim < 0.04) return null;
  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.08, -2]} receiveShadow>
        <circleGeometry args={[11.5, 36]} />
        <GravelMaterial tint={reclaim > 0.5 ? "#9dbe86" : "#ffffff"} opacity={Math.max(strength, reclaim * 0.85)} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0.5, 0]} position={[-16, 0.07, 4]}>
        <planeGeometry args={[24, 2.3]} />
        <meshStandardMaterial color="#6f685e" roughness={1} transparent opacity={strength * 0.9} />
      </mesh>
    </group>
  );
}

function Seismic({ strength, pad }: { strength: number; pad: number }) {
  if (strength < 0.04) return null;
  return (
    <group>
      {SEISMIC.map((line) => {
        const x = (line.x0 + line.x1) / 2;
        const y = terrainHeight(x, line.z, pad) + 0.12;
        return (
          <mesh key={line.z} position={[x, y, line.z]}>
            <boxGeometry args={[line.x1 - line.x0, 0.08, 0.18]} />
            <meshBasicMaterial color="#d5ecff" transparent opacity={0.8 * strength} />
          </mesh>
        );
      })}
    </group>
  );
}

function Cores({ strength, pad }: { strength: number; pad: number }) {
  if (strength < 0.04) return null;
  return (
    <group>
      {CORES.map(([x, z]) => {
        const y = terrainHeight(x, z, pad);
        return (
          <group key={`${x}-${z}`} position={[x, y, z]}>
            <mesh position={[0, -1.4, 0]}>
              <cylinderGeometry args={[0.12, 0.12, 2.8, 6]} />
              <meshStandardMaterial color="#5c4a3a" />
            </mesh>
            <mesh position={[0, 1.15, 0]}>
              <cylinderGeometry args={[0.07, 0.09, 2.2, 5]} />
              <meshStandardMaterial color="#d5dde4" metalness={0.4} roughness={0.4} transparent opacity={strength} />
            </mesh>
          </group>
        );
      })}
    </group>
  );
}

function GravelMaterial({ tint, opacity }: { tint: string; opacity: number }) {
  const maps = useSurfaceMaps();
  return (
    <meshStandardMaterial
      color={tint}
      map={maps?.gravel.map}
      normalMap={maps?.gravel.normalMap}
      roughnessMap={maps?.gravel.roughnessMap}
      roughness={1}
      metalness={0.02}
      transparent
      opacity={opacity}
    />
  );
}

function SteelMaterial({ color = "#e4ebf0" }: { color?: string }) {
  const maps = useSurfaceMaps();
  return (
    <meshStandardMaterial
      color={color}
      map={maps?.steel.map}
      normalMap={maps?.steel.normalMap}
      roughnessMap={maps?.steel.roughnessMap}
      metalness={0.82}
      roughness={maps ? 0.85 : 0.32}
    />
  );
}

function Rig() {
  const legs: [number, number][] = [
    [-1.15, -0.85],
    [1.15, -0.85],
    [-1.15, 0.85],
    [1.15, 0.85],
  ];
  return (
    <group position={[0, 0, -2.1]}>
      <mesh position={[0, 0.55, 0]}>
        <boxGeometry args={[6.4, 1.05, 4.3]} />
        <meshStandardMaterial color="#6d624f" roughness={0.9} />
      </mesh>
      <mesh position={[0, 1.18, 0]}>
        <boxGeometry args={[5.2, 0.16, 3.5]} />
        <meshStandardMaterial color="#8d97a1" metalness={0.45} roughness={0.45} />
      </mesh>
      {legs.map(([x, z]) => (
        <mesh key={`${x}${z}`} position={[x, 8.3, z]} castShadow>
          <boxGeometry args={[0.18, 14.2, 0.18]} />
          <SteelMaterial />
        </mesh>
      ))}
      <mesh position={[0, 8.2, 0.85]} rotation={[0, 0, 0.62]} castShadow>
        <boxGeometry args={[0.07, 9.2, 0.07]} />
        <SteelMaterial color="#c5d0d8" />
      </mesh>
      <mesh position={[0, 8.2, 0.85]} rotation={[0, 0, -0.62]} castShadow>
        <boxGeometry args={[0.07, 9.2, 0.07]} />
        <SteelMaterial color="#c5d0d8" />
      </mesh>
      <mesh position={[0, 8.2, -0.85]} rotation={[0, 0, 0.62]} castShadow>
        <boxGeometry args={[0.07, 9.2, 0.07]} />
        <SteelMaterial color="#c5d0d8" />
      </mesh>
      <mesh position={[0, 6.4, 0]} castShadow>
        <boxGeometry args={[2.5, 0.12, 1.9]} />
        <SteelMaterial color="#f0d7a4" />
      </mesh>
      {Array.from({ length: 5 }, (_, index) => {
        const y = 2.5 + index * 2.5;
        return (
          <group key={y}>
            <mesh position={[0, y, -0.85]} castShadow>
              <boxGeometry args={[2.46, 0.08, 0.08]} />
              <SteelMaterial />
            </mesh>
            <mesh position={[0, y, 0.85]} castShadow>
              <boxGeometry args={[2.46, 0.08, 0.08]} />
              <SteelMaterial />
            </mesh>
            <mesh position={[-1.15, y, 0]} castShadow>
              <boxGeometry args={[0.08, 0.08, 1.86]} />
              <SteelMaterial />
            </mesh>
            <mesh position={[1.15, y, 0]} castShadow>
              <boxGeometry args={[0.08, 0.08, 1.86]} />
              <SteelMaterial />
            </mesh>
          </group>
        );
      })}
      <mesh position={[0, 15.45, 0]} castShadow>
        <boxGeometry args={[2.9, 0.38, 2.15]} />
        <SteelMaterial />
      </mesh>
      <mesh position={[-2.6, 0.55, 1.1]} rotation={[0, 0.3, Math.PI / 2]} castShadow>
        <cylinderGeometry args={[0.18, 0.18, 2.4, 8]} />
        <SteelMaterial color="#b9c3cb" />
      </mesh>
      <mesh position={[-2.6, 0.85, 1.1]} rotation={[0, 0.3, Math.PI / 2]} castShadow>
        <cylinderGeometry args={[0.16, 0.16, 2.4, 8]} />
        <SteelMaterial color="#c48a52" />
      </mesh>
      <mesh position={[0, 10, 0]}>
        <cylinderGeometry args={[0.08, 0.08, 6.2, 6]} />
        <meshStandardMaterial color="#f2f5f7" metalness={0.5} roughness={0.35} />
      </mesh>
      <mesh position={[2.15, 1.7, 0.2]}>
        <boxGeometry args={[1.5, 1.1, 1.8]} />
        <meshStandardMaterial color="#2f5f86" roughness={0.6} />
      </mesh>
      <mesh position={[-2.4, 0.7, 1.5]} rotation={[0, 0.4, Math.PI / 2]}>
        <cylinderGeometry args={[0.16, 0.16, 3.2, 6]} />
        <meshStandardMaterial color="#8a5a32" roughness={0.7} />
      </mesh>
      <pointLight position={[1.4, 2.2, 1.2]} color="#ffc48a" intensity={6} distance={14} />
    </group>
  );
}

function Flowlines() {
  return (
    <group>
      <mesh position={[-8, 0.55, -8]} rotation={[0.4, 0.55, Math.PI / 2]} castShadow>
        <cylinderGeometry args={[0.12, 0.12, 16, 8]} />
        <SteelMaterial color="#d7dee4" />
      </mesh>
      <mesh position={[-4, 0.42, -5.2]} rotation={[0.15, 0.4, 0]} castShadow>
        <cylinderGeometry args={[0.08, 0.08, 8, 6]} />
        <SteelMaterial color="#e0b15a" />
      </mesh>
    </group>
  );
}

function Plant({ strength, flowOn }: { strength: number; flowOn: boolean }) {
  const puff = useRef<Mesh>(null);
  useFrame(({ clock }) => {
    const mesh = puff.current;
    if (!mesh) return;
    const t = clock.elapsedTime;
    mesh.position.y = 8.2 + (t % 2.4) * 0.8;
    mesh.scale.setScalar(flowOn ? 0.7 + (t % 2.4) * 0.35 : 0.001);
  });
  const opacity = Math.min(1, strength);
  return (
    <group position={[-18, 0, -14]}>
      <mesh position={[0, 2.3, 0]}>
        <boxGeometry args={[8, 4.4, 4.4]} />
        <meshStandardMaterial color="#d5dbe0" metalness={0.28} roughness={0.55} transparent opacity={opacity} />
      </mesh>
      <mesh position={[1.8, 6.4, 0.3]}>
        <cylinderGeometry args={[0.42, 0.55, 4.6, 8]} />
        <meshStandardMaterial color="#aeb8c0" metalness={0.45} roughness={0.4} transparent opacity={opacity} />
      </mesh>
      <mesh ref={puff} position={[1.8, 8.4, 0.3]}>
        <sphereGeometry args={[0.7, 10, 8]} />
        <meshBasicMaterial color="#f4f7f8" transparent opacity={0.28} depthWrite={false} />
      </mesh>
      {[-3.6, 3.8].map((x) => (
        <mesh key={x} position={[x, 2.1, 3.2]}>
          <cylinderGeometry args={[1.15, 1.15, 3.6, 12]} />
          <meshStandardMaterial color="#b9d4e4" metalness={0.35} roughness={0.35} transparent opacity={opacity} />
        </mesh>
      ))}
      <mesh position={[6.2, 1.35, 0.4]} rotation={[0, 0.2, Math.PI / 2]}>
        <cylinderGeometry args={[1.05, 1.05, 5.4, 12]} />
        <meshStandardMaterial color="#8f98a1" metalness={0.55} roughness={0.35} transparent opacity={opacity} />
      </mesh>
      <mesh position={[3.2, 0.7, -1.6]}>
        <boxGeometry args={[4.2, 0.28, 0.28]} />
        <meshStandardMaterial color="#66727c" metalness={0.5} roughness={0.4} />
      </mesh>
    </group>
  );
}
