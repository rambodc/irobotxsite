import { useRef } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { BackSide, Vector3 } from "three";
import { stageById } from "../stages";
import type { MethodId, StageId } from "../types";
import { CameraRig } from "./CameraRig";
import { Forest } from "./Forest";
import { Subsurface } from "./Subsurface";
import { Surface } from "./Surface";
import { Terrain } from "./Terrain";

export type SceneHotspot = {
  id: string;
  title: string;
  position: [number, number, number];
};

type Props = {
  stageId: StageId;
  paused: boolean;
  cutaway: boolean;
  year: number;
  method: MethodId;
  flowOn: boolean;
  steer: number;
  drillRef: { current: number };
  reducedMotion: boolean;
  hotspots: SceneHotspot[];
  onHotspot: (id: string) => void;
  onReady: () => void;
};

export default function ExplorerScene(props: Props) {
  const stage = stageById(props.stageId);
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});
  return (
    <>
      <Canvas
        className="ex-canvas"
        dpr={[1, 1.5]}
        camera={{ fov: 38, near: 0.1, far: 340, position: stage.camera.position }}
        gl={{ antialias: true, powerPreference: "high-performance", alpha: false }}
        onCreated={({ gl }) => {
          gl.localClippingEnabled = true;
          gl.setClearColor("#9eb0ae");
          gl.toneMappingExposure = 1.05;
        }}
      >
        <Sky />
        <fog attach="fog" args={["#c5d2ce", 78, 175]} />
        <hemisphereLight args={["#e7f2fb", "#4d4938", 0.92]} />
        <directionalLight position={[30, 42, 16]} intensity={1.65} color="#fff4e4" />
        <directionalLight position={[-22, 16, -16]} intensity={0.3} color="#b9cce6" />
        <ambientLight intensity={0.14} />
        <CameraRig
          pose={stage.camera}
          paused={props.paused}
          reduced={props.reducedMotion}
          onReady={props.onReady}
        />
        <Terrain pad={stage.features.pad} reclaim={stage.features.reclaim} cutaway={props.cutaway} />
        <Forest
          pad={stage.features.pad}
          clear={stage.features.clear}
          reclaim={stage.features.reclaim}
          cutaway={props.cutaway}
        />
        <Surface features={stage.features} flowOn={props.flowOn} />
        <Subsurface
          features={stage.features}
          cutaway={props.cutaway}
          steer={props.steer}
          drillRef={props.drillRef}
          method={props.method}
          year={props.year}
          flowOn={props.flowOn}
        />
        <ProjectHotspots hotspots={props.hotspots} refs={refs} />
      </Canvas>
      <div className="ex-hotspots">
        {props.hotspots.map((spot) => (
          <button
            key={spot.id}
            type="button"
            className="ex-hotspot"
            ref={(node) => {
              refs.current[spot.id] = node;
            }}
            onClick={() => props.onHotspot(spot.id)}
          >
            {spot.title}
          </button>
        ))}
      </div>
    </>
  );
}

function Sky() {
  return (
    <mesh frustumCulled={false}>
      <sphereGeometry args={[230, 28, 16]} />
      <shaderMaterial
        side={BackSide}
        depthWrite={false}
        vertexShader="varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }"
        fragmentShader="varying vec3 vP; void main(){ float h = normalize(vP).y; vec3 zenith = vec3(0.28, 0.50, 0.76); vec3 mid = vec3(0.62, 0.78, 0.86); vec3 haze = vec3(0.77, 0.83, 0.81); vec3 col = mix(haze, mix(mid, zenith, smoothstep(0.08, 0.8, h)), smoothstep(-0.05, 0.28, h)); gl_FragColor = vec4(col, 1.0); }"
      />
    </mesh>
  );
}

function ProjectHotspots({
  hotspots,
  refs,
}: {
  hotspots: SceneHotspot[];
  refs: { current: Record<string, HTMLButtonElement | null> };
}) {
  const { camera, size } = useThree();
  const point = useRef(new Vector3());
  useFrame(() => {
    const width = size.width;
    const height = size.height;
    for (const spot of hotspots) {
      const element = refs.current[spot.id];
      if (!element) continue;
      point.current.set(spot.position[0], spot.position[1], spot.position[2]).project(camera);
      const behind = point.current.z > 1;
      const x = (point.current.x * 0.5 + 0.5) * width;
      const y = (-point.current.y * 0.5 + 0.5) * height;
      const off = behind || x < -80 || y < -80 || x > width + 80 || y > height + 80;
      element.style.transform = `translate3d(${x}px, ${y}px, 0) translate(-50%, -130%)`;
      element.style.visibility = off ? "hidden" : "visible";
    }
  });
  return null;
}
