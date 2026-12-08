import { useEffect, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import {
  BackSide,
  EquirectangularReflectionMapping,
  PCFSoftShadowMap,
  PMREMGenerator,
  Vector3,
  type Texture,
} from "three";
import { RGBELoader } from "three/examples/jsm/loaders/RGBELoader.js";
import { stageById } from "../stages";
import type { CameraPose, MethodId, StageId } from "../types";
import { CameraRig } from "./CameraRig";
import { Forest } from "./Forest";
import { MapsProvider } from "./maps";
import { Satellite } from "./Satellite";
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
  onMapReady: () => void;
  pose: CameraPose;
  showMap: boolean;
  revealSite: boolean;
  snap: number;
};

export default function ExplorerScene(props: Props) {
  const stage = stageById(props.stageId);
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});
  return (
    <>
      <Canvas
        className="ex-canvas"
        dpr={[1, 1.5]}
        camera={{ fov: 38, near: 0.35, far: 900, position: props.pose.position }}
        shadows
        gl={{ antialias: true, powerPreference: "high-performance", alpha: false }}
        onCreated={({ gl }) => {
          gl.localClippingEnabled = true;
          gl.shadowMap.enabled = true;
          gl.shadowMap.type = PCFSoftShadowMap;
          gl.setClearColor("#9eb0ae");
          gl.toneMappingExposure = 0.92;
        }}
      >
        <Hdri />
        <fog attach="fog" args={props.revealSite && !props.showMap ? ["#c5d0cc", 55, 170] : ["#c9d3d0", 700, 2200]} />
        <hemisphereLight args={["#d5e6f5", "#4a4636", 0.45]} />
        <directionalLight
          castShadow
          position={[28, 46, 18]}
          intensity={1.7}
          color="#fff3e2"
          shadow-mapSize-width={1024}
          shadow-mapSize-height={1024}
          shadow-camera-near={4}
          shadow-camera-far={90}
          shadow-camera-left={-28}
          shadow-camera-right={28}
          shadow-camera-top={28}
          shadow-camera-bottom={-28}
          shadow-bias={-0.0006}
        />
        <directionalLight position={[-18, 14, -12]} intensity={0.18} color="#b7cbe4" />
        <CameraRig
          pose={props.pose}
          paused={props.paused}
          reduced={props.reducedMotion}
          snap={props.snap}
          onReady={props.onReady}
        />
        <MapLayer show={props.showMap} onReady={props.onMapReady} />
        {props.revealSite && (
          <MapsProvider>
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
          </MapsProvider>
        )}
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

function MapLayer({ show, onReady }: { show: boolean; onReady: () => void }) {
  const keep = useRef(show);
  if (show) keep.current = true;
  if (!keep.current) return null;
  return <Satellite show={show} onReady={onReady} />;
}

function Hdri() {
  const { gl, scene } = useThree();
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let hdr: Texture | null = null;
    let env: Texture | null = null;
    let live = true;
    let spent = false;
    const pmrem = new PMREMGenerator(gl);
    new RGBELoader().load("/explorer/sky.hdr", (texture) => {
      if (!live) {
        texture.dispose();
        if (!spent) pmrem.dispose();
        spent = true;
        return;
      }
      texture.mapping = EquirectangularReflectionMapping;
      env = pmrem.fromEquirectangular(texture).texture;
      scene.environment = env;
      scene.background = texture;
      scene.environmentIntensity = 0.8;
      hdr = texture;
      pmrem.dispose();
      spent = true;
      setReady(true);
    });
    return () => {
      live = false;
      if (hdr && scene.background === hdr) scene.background = null;
      if (env && scene.environment === env) scene.environment = null;
      hdr?.dispose();
      env?.dispose();
      if (!spent) pmrem.dispose();
    };
  }, [gl, scene]);
  return ready ? null : <Sky />;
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
