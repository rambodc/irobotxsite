import { useLayoutEffect, useMemo, useRef, type RefObject } from "react";
import { useFrame } from "@react-three/fiber";
import {
  AdditiveBlending,
  CylinderGeometry,
  InstancedMesh,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  Quaternion,
  SphereGeometry,
  Vector3,
} from "three";
import type { MethodId, StageFeatures } from "../types";
import {
  BUILD_X,
  INJECTOR_Y,
  LATERAL,
  PRODUCER_Y,
  sampleWell,
  terrainHeight,
  type WellId,
} from "../world";

type Props = {
  features: StageFeatures;
  cutaway: boolean;
  steer: number;
  drillRef: RefObject<number>;
  method: MethodId;
  year: number;
  flowOn: boolean;
};

export function Subsurface({ features, cutaway, steer, drillRef, method, year, flowOn }: Props) {
  return (
    <group>
      {cutaway && <Strata />}
      {cutaway && features.wells !== "off" && (
        <group>
          <WellTube
            which="producer"
            color="#ff8c38"
            emissive="#ff5a12"
            radius={1.15}
            steer={steer}
            mode={features.wells}
            drillRef={drillRef}
          />
          <WellTube
            which="injector"
            color="#ffd27a"
            emissive="#ffb03a"
            radius={1.05}
            steer={steer}
            mode={features.wells}
            drillRef={drillRef}
          />
        </group>
      )}
      {cutaway && features.liner > 0.05 && <Liners strength={features.liner} />}
      {features.wellheads > 0.05 && <Wellheads strength={features.wellheads} />}
      {cutaway && features.chamber > 0 && (
        <Recovery method={method} year={year} flowOn={flowOn} />
      )}
    </group>
  );
}

function Strata() {
  const x = 520;
  const z = -90;
  const width = 1400;
  const depth = 220;
  return (
    <group>
      <Slab top={-1} bottom={-280} color="#6b5344" emissive="#2a1c14" intensity={0.08} opacity={0.82} order={1} x={x} z={z} width={width} depth={depth} />
      <Slab top={-280} bottom={-350} color="#3c5162" emissive="#16324d" intensity={0.25} opacity={0.84} order={2} x={x} z={z} width={width} depth={depth} />
      <Slab top={-350} bottom={-440} color="#e3943a" emissive="#ff7418" intensity={0.7} opacity={0.55} order={3} x={x} z={z} width={width} depth={depth} />
      <Slab top={-440} bottom={-560} color="#171c22" emissive="#05070a" intensity={0.04} opacity={0.9} order={1} x={x} z={z} width={width} depth={depth} />
      <mesh position={[560, -395, 20]} renderOrder={4}>
        <planeGeometry args={[1100, 90]} />
        <meshBasicMaterial color="#ff9a3a" transparent opacity={0.22} depthWrite={false} blending={AdditiveBlending} />
      </mesh>
    </group>
  );
}

function Slab({
  top,
  bottom,
  color,
  emissive,
  intensity,
  opacity,
  order,
  x,
  z,
  width,
  depth,
}: {
  top: number;
  bottom: number;
  color: string;
  emissive: string;
  intensity: number;
  opacity: number;
  order: number;
  x: number;
  z: number;
  width: number;
  depth: number;
}) {
  const height = top - bottom;
  return (
    <mesh position={[x, (top + bottom) / 2, z]} renderOrder={order}>
      <boxGeometry args={[width, height, depth]} />
      <meshStandardMaterial
        color={color}
        emissive={emissive}
        emissiveIntensity={intensity}
        transparent
        opacity={opacity}
        roughness={0.8}
        metalness={0.04}
        depthWrite={false}
      />
    </mesh>
  );
}

function WellTube({
  which,
  color,
  emissive,
  radius,
  steer,
  mode,
  drillRef,
}: {
  which: WellId;
  color: string;
  emissive: string;
  radius: number;
  steer: number;
  mode: StageFeatures["wells"];
  drillRef: RefObject<number>;
}) {
  const solid = useRef<InstancedMesh>(null);
  const ghost = useRef<InstancedMesh>(null);
  const bit = useRef<Mesh>(null);
  const steps = 72;
  const samples = useMemo(() => sampleWell(which, steer, steps), [which, steer]);
  const segments = steps - 1;
  const geometry = useMemo(() => new CylinderGeometry(radius, radius, 1, 6), [radius]);
  const solidMat = useMemo(
    () =>
      new MeshStandardMaterial({
        color,
        emissive,
        emissiveIntensity: mode === "faint" ? 0.25 : 0.85,
        roughness: 0.35,
        metalness: 0.25,
        transparent: mode === "faint",
        opacity: mode === "faint" ? 0.35 : 1,
      }),
    [color, emissive, mode],
  );
  const ghostMat = useMemo(
    () =>
      new MeshStandardMaterial({
        color,
        emissive,
        emissiveIntensity: 0.2,
        transparent: true,
        opacity: 0.4,
        depthWrite: false,
      }),
    [color, emissive],
  );

  useLayoutEffect(() => {
    writeSegments(solid.current, samples, segments);
    writeSegments(ghost.current, samples, segments);
    if (solid.current) solid.current.count = 0;
    if (bit.current) bit.current.visible = false;
  }, [samples, segments]);

  useFrame(() => {
    const mesh = solid.current;
    if (!mesh) return;
    const reveal = mode === "drill" ? (drillRef.current ?? 0) : 1;
    const next = Math.max(0, Math.min(segments, Math.round(reveal * segments)));
    if (mesh.count !== next) mesh.count = next;
    const marker = bit.current;
    if (!marker) return;
    const index = Math.min(steps - 1, Math.floor(reveal * (steps - 1)));
    marker.position.set(samples[index * 3], samples[index * 3 + 1], samples[index * 3 + 2]);
    marker.visible = mode === "drill" && which === "producer" && reveal > 0.02 && reveal < 0.995;
  });

  return (
    <group>
      {mode === "drill" && (
        <instancedMesh ref={ghost} args={[geometry, ghostMat, segments]} frustumCulled={false} />
      )}
      <instancedMesh ref={solid} args={[geometry, solidMat, segments]} frustumCulled={false} />
      <mesh ref={bit}>
        <sphereGeometry args={[0.42, 12, 10]} />
        <meshBasicMaterial color="#fff1c9" />
      </mesh>
    </group>
  );
}

function writeSegments(mesh: InstancedMesh | null, samples: Float32Array, segments: number) {
  if (!mesh) return;
  const up = new Vector3(0, 1, 0);
  const direction = new Vector3();
  const midpoint = new Vector3();
  const quaternion = new Quaternion();
  const dummy = new Object3D();
  for (let index = 0; index < segments; index++) {
    const ax = samples[index * 3];
    const ay = samples[index * 3 + 1];
    const az = samples[index * 3 + 2];
    const bx = samples[(index + 1) * 3];
    const by = samples[(index + 1) * 3 + 1];
    const bz = samples[(index + 1) * 3 + 2];
    direction.set(bx - ax, by - ay, bz - az);
    const length = direction.length() || 0.001;
    midpoint.set((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2);
    direction.multiplyScalar(1 / length);
    quaternion.setFromUnitVectors(up, direction);
    dummy.position.copy(midpoint);
    dummy.quaternion.copy(quaternion);
    dummy.scale.set(1, length, 1);
    dummy.updateMatrix();
    mesh.setMatrixAt(index, dummy.matrix);
  }
  mesh.instanceMatrix.needsUpdate = true;
  mesh.count = segments;
}

function Liners({ strength }: { strength: number }) {
  return (
    <group>
      <mesh position={[BUILD_X + LATERAL / 2, PRODUCER_Y, 0]} rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[1.7, 1.7, LATERAL, 8, 1, true]} />
        <meshBasicMaterial color="#d9f6ff" wireframe transparent opacity={0.8 * strength} />
      </mesh>
      <mesh position={[BUILD_X + LATERAL / 2, INJECTOR_Y, 0]} rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[1.45, 1.45, LATERAL, 8, 1, true]} />
        <meshBasicMaterial color="#ffe3b0" wireframe transparent opacity={0.7 * strength} />
      </mesh>
    </group>
  );
}

function Wellheads({ strength }: { strength: number }) {
  const heads: [number, string][] = [
    [-4, "#c24b34"],
    [4, "#e0a15a"],
  ];
  return (
    <group>
      {heads.map(([z, accent]) => {
        const y = terrainHeight(0, z, 1);
        return <Wellhead key={z} position={[0, y, z]} accent={accent} strength={strength} />;
      })}
    </group>
  );
}

function Wellhead({
  position,
  accent,
  strength,
}: {
  position: [number, number, number];
  accent: string;
  strength: number;
}) {
  return (
    <group position={position}>
      <mesh position={[0, 0.55, 0]} castShadow>
        <cylinderGeometry args={[0.22, 0.28, 1.05, 8]} />
        <meshStandardMaterial color="#d5dde3" metalness={0.72} roughness={0.28} transparent opacity={strength} />
      </mesh>
      <mesh position={[0, 1.25, 0]} castShadow>
        <boxGeometry args={[0.7, 0.28, 0.42]} />
        <meshStandardMaterial color={accent} roughness={0.4} metalness={0.2} transparent opacity={strength} />
      </mesh>
      <mesh position={[0, 1.62, 0]} castShadow>
        <boxGeometry args={[0.48, 0.22, 0.48]} />
        <meshStandardMaterial color="#e7eef2" metalness={0.6} roughness={0.3} transparent opacity={strength} />
      </mesh>
      <mesh position={[0.46, 1.25, 0]} rotation={[0, 0, Math.PI / 2]} castShadow>
        <cylinderGeometry args={[0.07, 0.07, 0.55, 6]} />
        <meshStandardMaterial color="#f2f5f7" metalness={0.75} roughness={0.25} transparent opacity={strength} />
      </mesh>
      <mesh position={[0, 1.25, 0.36]} rotation={[Math.PI / 2, 0, 0]} castShadow>
        <cylinderGeometry args={[0.06, 0.06, 0.4, 6]} />
        <meshStandardMaterial color="#d7dee4" metalness={0.7} roughness={0.3} transparent opacity={strength} />
      </mesh>
      <mesh position={[-0.7, 0.35, 0.15]} rotation={[0, 0, Math.PI / 2]} castShadow>
        <cylinderGeometry args={[0.05, 0.05, 1.1, 6]} />
        <meshStandardMaterial color="#e0b15a" metalness={0.45} roughness={0.4} transparent opacity={strength} />
      </mesh>
    </group>
  );
}

function Recovery({ method, year, flowOn }: { method: MethodId; year: number; flowOn: boolean }) {
  const chamber = useRef<Mesh>(null);
  const glow = useRef(0);
  const drops = useRef<InstancedMesh>(null);
  const dummy = useMemo(() => new Object3D(), []);
  const dropCount = 28;
  const dropGeo = useMemo(() => new SphereGeometry(1, 6, 6), []);
  const dropMat = useMemo(() => new MeshBasicMaterial({ color: "#6a3a16" }), []);
  useLayoutEffect(() => {
    if (drops.current) drops.current.count = 0;
    if (chamber.current) chamber.current.scale.setScalar(0.001);
  }, []);
  useFrame(({ clock }, dt) => {
    const goal = flowOn ? Math.max(0.04, year / 10) : 0;
    glow.current += (goal - glow.current) * (1 - Math.exp(-Math.min(dt, 0.05) * 2.4));
    const mesh = chamber.current;
    if (mesh) {
      const amount = glow.current;
      if (method === "electric") {
        mesh.visible = amount > 0.02;
        mesh.position.set(BUILD_X + LATERAL / 2, PRODUCER_Y, 0);
        mesh.scale.set(LATERAL * 0.48, 2.2, 2.2);
        const material = mesh.material as MeshStandardMaterial;
        material.color.set("#7ec8ff");
        material.emissive.set("#3aa0ff");
      } else if (method === "css") {
        mesh.visible = amount > 0.02;
        mesh.position.set(20, -220, 0);
        mesh.scale.setScalar(18 + amount * 55);
        const material = mesh.material as MeshStandardMaterial;
        material.color.set("#ffb15e");
        material.emissive.set("#ff7a22");
      } else {
        mesh.visible = amount > 0.02;
        const length = (0.2 + amount * 0.75) * LATERAL;
        mesh.position.set(BUILD_X + length * 0.35, (PRODUCER_Y + INJECTOR_Y) / 2, 0);
        mesh.scale.set(length, 8 + amount * 26, 10 + amount * 24);
        const material = mesh.material as MeshStandardMaterial;
        material.color.set(method === "solvent" ? "#d7c2ff" : "#ffb15e");
        material.emissive.set(method === "solvent" ? "#9a78e0" : "#ff7418");
      }
    }
    const field = drops.current;
    if (!field) return;
    const show = flowOn && (method === "steam" || method === "solvent");
    const t = clock.elapsedTime;
    for (let index = 0; index < dropCount; index++) {
      const along = (index / dropCount + t * 0.03) % 1;
      const fall = (t * 0.35 + index * 0.17) % 1;
      const reach = Math.max(0.15, glow.current);
      dummy.position.set(
        BUILD_X + along * LATERAL * reach,
        INJECTOR_Y + (PRODUCER_Y - INJECTOR_Y) * fall,
        0,
      );
      dummy.scale.setScalar(show ? 0.7 : 0.0001);
      dummy.updateMatrix();
      field.setMatrixAt(index, dummy.matrix);
    }
    field.count = show ? dropCount : 0;
    field.instanceMatrix.needsUpdate = true;
  });
  return (
    <group>
      <mesh ref={chamber} renderOrder={6}>
        <sphereGeometry args={[1, 28, 18]} />
        <meshStandardMaterial
          color="#ffb15e"
          emissive="#ff7418"
          emissiveIntensity={1.1}
          transparent
          opacity={0.42}
          depthWrite={false}
          roughness={0.45}
        />
      </mesh>
      <instancedMesh ref={drops} args={[dropGeo, dropMat, dropCount]} frustumCulled={false} renderOrder={7} />
      <HeatLight method={method} flowOn={flowOn} />
    </group>
  );
}

function HeatLight({ method, flowOn }: { method: MethodId; flowOn: boolean }) {
  if (!flowOn) return null;
  const color = method === "electric" ? "#7ec8ff" : method === "solvent" ? "#c9b0ff" : "#ff8a32";
  return <pointLight position={[650, -390, 30]} color={color} intensity={80} distance={500} />;
}
