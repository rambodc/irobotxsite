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
import { CORES, LEASE, SEISMIC, terrainHeight } from "../world";
import { useSurfaceMaps } from "./maps";

export function Surface({ features, flowOn }: { features: StageFeatures; flowOn: boolean }) {
  return (
    <group>
      <Lease strength={features.lease} pad={features.pad} />
      <Rocks pad={features.pad} />
      {features.pad > 0.4 && <Crew />}
      <Pad strength={features.pad} reclaim={features.reclaim} />
      <Seismic strength={features.seismic} pad={features.pad} />
      <Cores strength={features.cores} pad={features.pad} />
      {features.rig > 0.2 && <Rig />}
      {features.wellheads > 0.2 && <Flowlines />}
      {features.plant > 0.05 && <Plant strength={features.plant} flowOn={flowOn} />}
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
      <mesh geometry={fill} rotation={[-Math.PI / 2, 0, 0]} position={[0, 1.2, 0]}>
        <meshBasicMaterial color="#d5ffb0" transparent opacity={0.04 * strength} depthWrite={false} />
      </mesh>
    </group>
  );
}

function Rocks({ pad }: { pad: number }) {
  const rocks: [number, number, number][] = [
    [-20, -110, 1.6],
    [210, -90, 2.1],
    [190, 100, 1.4],
    [-30, 120, 1.8],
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
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[60, 0.25, 0]} receiveShadow>
        <planeGeometry args={[200, 150]} />
        <GravelMaterial tint={reclaim > 0.5 ? "#9dbe86" : "#ffffff"} opacity={Math.max(strength, reclaim * 0.55)} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0.35]} position={[-30, 0.2, 70]}>
        <planeGeometry args={[180, 8]} />
        <meshStandardMaterial color="#6f685e" roughness={1} transparent opacity={strength * 0.85} />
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
            <boxGeometry args={[line.x1 - line.x0, 0.35, 1.4]} />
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
            <mesh position={[0, -2, 0]}>
              <cylinderGeometry args={[0.35, 0.35, 6, 6]} />
              <meshStandardMaterial color="#5c4a3a" />
            </mesh>
            <mesh position={[0, 4, 0]}>
              <cylinderGeometry args={[0.2, 0.28, 8, 6]} />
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

function Crew() {
  return (
    <group>
      <Person position={[36, 0, 14]} />
      <Truck position={[78, 0, 28]} />
      <Truck position={[95, 0, -22]} />
    </group>
  );
}

function Person({ position }: { position: [number, number, number] }) {
  return (
    <group position={position}>
      <mesh position={[0, 0.95, 0]} castShadow>
        <cylinderGeometry args={[0.28, 0.32, 1.15, 8]} />
        <meshStandardMaterial color="#c4553a" />
      </mesh>
      <mesh position={[0, 1.72, 0]} castShadow>
        <sphereGeometry args={[0.22, 8, 8]} />
        <meshStandardMaterial color="#e6c2a2" />
      </mesh>
    </group>
  );
}

function Truck({ position }: { position: [number, number, number] }) {
  return (
    <group position={position}>
      <mesh position={[0, 1.15, 0]} castShadow>
        <boxGeometry args={[7.4, 2.2, 2.5]} />
        <meshStandardMaterial color="#d7dee4" metalness={0.4} roughness={0.45} />
      </mesh>
      <mesh position={[-2.2, 1.7, 0]} castShadow>
        <boxGeometry args={[2.2, 1.6, 2.3]} />
        <meshStandardMaterial color="#2f4f6b" />
      </mesh>
    </group>
  );
}

function Rig() {
  const legs: [number, number][] = [
    [-4, -3],
    [4, -3],
    [-4, 3],
    [4, 3],
  ];
  return (
    <group position={[12, 0, 0]}>
      <mesh position={[0, 2, 0]} receiveShadow>
        <boxGeometry args={[18, 4, 12]} />
        <meshStandardMaterial color="#6d624f" roughness={0.9} />
      </mesh>
      <mesh position={[0, 4.2, 0]}>
        <boxGeometry args={[14, 0.35, 9]} />
        <SteelMaterial />
      </mesh>
      {legs.map(([x, z]) => (
        <mesh key={`${x}${z}`} position={[x, 24, z]} castShadow>
          <boxGeometry args={[0.45, 40, 0.45]} />
          <SteelMaterial />
        </mesh>
      ))}
      <mesh position={[0, 24, 3]} rotation={[0, 0, 0.55]} castShadow>
        <boxGeometry args={[0.28, 28, 0.28]} />
        <SteelMaterial color="#c5d0d8" />
      </mesh>
      <mesh position={[0, 24, 3]} rotation={[0, 0, -0.55]} castShadow>
        <boxGeometry args={[0.28, 28, 0.28]} />
        <SteelMaterial color="#c5d0d8" />
      </mesh>
      <mesh position={[0, 18, 0]} castShadow>
        <boxGeometry args={[8.4, 0.3, 6.4]} />
        <SteelMaterial color="#f0d7a4" />
      </mesh>
      {Array.from({ length: 6 }, (_, index) => {
        const y = 8 + index * 6;
        return (
          <group key={y}>
            <mesh position={[0, y, -3]} castShadow>
              <boxGeometry args={[8.2, 0.22, 0.22]} />
              <SteelMaterial />
            </mesh>
            <mesh position={[0, y, 3]} castShadow>
              <boxGeometry args={[8.2, 0.22, 0.22]} />
              <SteelMaterial />
            </mesh>
            <mesh position={[-4, y, 0]} castShadow>
              <boxGeometry args={[0.22, 0.22, 6.2]} />
              <SteelMaterial />
            </mesh>
            <mesh position={[4, y, 0]} castShadow>
              <boxGeometry args={[0.22, 0.22, 6.2]} />
              <SteelMaterial />
            </mesh>
          </group>
        );
      })}
      <mesh position={[0, 44.4, 0]} castShadow>
        <boxGeometry args={[9, 0.8, 7]} />
        <SteelMaterial />
      </mesh>
      <mesh position={[-11, 1.2, 6]} rotation={[0, 0.2, Math.PI / 2]} castShadow>
        <cylinderGeometry args={[0.35, 0.35, 8, 8]} />
        <SteelMaterial color="#b9c3cb" />
      </mesh>
      <mesh position={[-11, 2.1, 6]} rotation={[0, 0.2, Math.PI / 2]} castShadow>
        <cylinderGeometry args={[0.32, 0.32, 8, 8]} />
        <SteelMaterial color="#c48a52" />
      </mesh>
      <mesh position={[0, 24, 0]}>
        <cylinderGeometry args={[0.16, 0.16, 22, 6]} />
        <meshStandardMaterial color="#f2f5f7" metalness={0.5} roughness={0.35} />
      </mesh>
      <mesh position={[9, 3.2, 1]} castShadow>
        <boxGeometry args={[4.5, 3.2, 3.4]} />
        <meshStandardMaterial color="#2f5f86" roughness={0.6} />
      </mesh>
      <pointLight position={[6, 8, 8]} color="#ffc48a" intensity={40} distance={50} />
    </group>
  );
}

function Flowlines() {
  return (
    <group>
      <mesh position={[-45, 1.4, -24]} rotation={[0.15, 0.7, Math.PI / 2]} castShadow>
        <cylinderGeometry args={[0.35, 0.35, 110, 8]} />
        <SteelMaterial color="#d7dee4" />
      </mesh>
      <mesh position={[-20, 1.1, -8]} rotation={[0.05, 0.4, Math.PI / 2]} castShadow>
        <cylinderGeometry args={[0.22, 0.22, 40, 6]} />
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
    mesh.position.y = 22 + (t % 2.4) * 3;
    mesh.scale.setScalar(flowOn ? 2.4 + (t % 2.4) * 1.2 : 0.001);
  });
  const opacity = Math.min(1, strength);
  return (
    <group position={[-95, 0, -48]}>
      <mesh position={[0, 7, 0]} castShadow>
        <boxGeometry args={[36, 14, 16]} />
        <meshStandardMaterial color="#d5dbe0" metalness={0.28} roughness={0.55} transparent opacity={opacity} />
      </mesh>
      <mesh position={[8, 18, 2]} castShadow>
        <cylinderGeometry args={[1.4, 1.8, 16, 8]} />
        <meshStandardMaterial color="#aeb8c0" metalness={0.45} roughness={0.4} transparent opacity={opacity} />
      </mesh>
      <mesh ref={puff} position={[8, 28, 2]}>
        <sphereGeometry args={[2.2, 10, 8]} />
        <meshBasicMaterial color="#f4f7f8" transparent opacity={0.28} depthWrite={false} />
      </mesh>
      {[-16, 18].map((x) => (
        <mesh key={x} position={[x, 6, 14]} castShadow>
          <cylinderGeometry args={[4, 4, 12, 12]} />
          <meshStandardMaterial color="#b9d4e4" metalness={0.35} roughness={0.35} transparent opacity={opacity} />
        </mesh>
      ))}
      <mesh position={[24, 4, 2]} rotation={[0, 0.2, Math.PI / 2]} castShadow>
        <cylinderGeometry args={[3.2, 3.2, 16, 12]} />
        <meshStandardMaterial color="#8f98a1" metalness={0.55} roughness={0.35} transparent opacity={opacity} />
      </mesh>
    </group>
  );
}
