import { useEffect, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { Fog, PerspectiveCamera, Spherical, Vector3 } from "three";
import type { CameraPose } from "../types";
import { clamp } from "../world";
import { detailFromHeight, siteDetail } from "./detail";

export function CameraRig({
  pose,
  paused,
  reduced,
  snap,
  onReady,
}: {
  pose: CameraPose;
  paused: boolean;
  reduced: boolean;
  snap: number;
  onReady: () => void;
}) {
  const { camera, gl, scene } = useThree();
  const pausedRef = useRef(paused);
  const ready = useRef(false);
  const orbit = useRef({ az: 0, el: 0, dist: 1 });
  const drag = useRef<{ x: number; y: number } | null>(null);
  const current = useRef<{ pos: Vector3; target: Vector3 } | null>(null);
  const goalPos = useRef(new Vector3());
  const goalTarget = useRef(new Vector3());
  const offset = useRef(new Vector3());
  const spherical = useRef(new Spherical());
  const perf = useRef({ acc: 0, frames: 0, dropped: false });
  const seenSnap = useRef(snap);
  if (current.current == null) {
    current.current = {
      pos: new Vector3(...pose.position),
      target: new Vector3(...pose.target),
    };
  }

  useEffect(() => {
    orbit.current = { az: 0, el: 0, dist: 1 };
  }, [pose]);

  useEffect(() => {
    const element = gl.domElement;
    element.style.touchAction = "none";
    const down = (event: PointerEvent) => {
      if (!pausedRef.current || event.button !== 0) return;
      drag.current = { x: event.clientX, y: event.clientY };
    };
    const move = (event: PointerEvent) => {
      if (!drag.current) return;
      const dx = event.clientX - drag.current.x;
      const dy = event.clientY - drag.current.y;
      drag.current = { x: event.clientX, y: event.clientY };
      orbit.current.az = clamp(orbit.current.az - dx * 0.005, -1.15, 1.15);
      orbit.current.el = clamp(orbit.current.el - dy * 0.0035, -0.45, 0.65);
    };
    const up = () => {
      drag.current = null;
    };
    const wheel = (event: WheelEvent) => {
      if (!pausedRef.current) return;
      event.preventDefault();
      const step = Math.sign(event.deltaY) * 0.07;
      orbit.current.dist = clamp(orbit.current.dist * (1 + step), 0.55, 1.85);
    };
    element.addEventListener("pointerdown", down);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    element.addEventListener("wheel", wheel, { passive: false });
    return () => {
      element.removeEventListener("pointerdown", down);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      element.removeEventListener("wheel", wheel);
    };
  }, [gl]);

  useFrame((_, dt) => {
    pausedRef.current = paused;
    const rig = current.current;
    if (!rig) return;
    goalPos.current.set(...pose.position);
    goalTarget.current.set(...pose.target);
    if (snap !== seenSnap.current) {
      seenSnap.current = snap;
      rig.pos.copy(goalPos.current);
      rig.target.copy(goalTarget.current);
    }
    const gap = rig.pos.distanceTo(goalPos.current);
    const rate = gap > 40 ? 0.75 : 2.4;
    const k = reduced ? 1 : 1 - Math.exp(-Math.min(dt, 0.05) * rate);
    rig.pos.lerp(goalPos.current, k);
    rig.target.lerp(goalTarget.current, k);
    if (!pausedRef.current) {
      orbit.current.az += (0 - orbit.current.az) * k;
      orbit.current.el += (0 - orbit.current.el) * k;
      orbit.current.dist += (1 - orbit.current.dist) * k;
    }
    offset.current.copy(rig.pos).sub(rig.target);
    if (offset.current.lengthSq() < 0.001) offset.current.set(0, 2, 8);
    spherical.current.setFromVector3(offset.current);
    spherical.current.theta += orbit.current.az;
    spherical.current.phi = clamp(spherical.current.phi + orbit.current.el, 0.18, Math.PI - 0.18);
    spherical.current.radius = Math.max(2, spherical.current.radius * orbit.current.dist);
    offset.current.setFromSpherical(spherical.current);
    camera.position.copy(rig.target).add(offset.current);
    camera.lookAt(rig.target);
    const height = camera.position.y;
    siteDetail.current = detailFromHeight(height);
    const distance = Math.max(camera.position.distanceTo(rig.target), 1);
    if (camera instanceof PerspectiveCamera) {
      camera.near = Math.min(4, Math.max(0.2, distance * 0.0015));
      camera.far = Math.min(2_500_000, Math.max(distance * 15, 12_000));
      camera.updateProjectionMatrix();
    }
    if (scene.fog instanceof Fog) {
      if (height > 800) {
        scene.fog.near = height * 0.55;
        scene.fog.far = Math.max(height * 12, 20_000);
      } else {
        scene.fog.near = 40;
        scene.fog.far = 2800;
      }
    }

    if (!perf.current.dropped) {
      perf.current.acc += dt;
      perf.current.frames += 1;
      if (perf.current.acc > 2) {
        if (perf.current.frames / perf.current.acc < 40) {
          gl.setPixelRatio(1);
          perf.current.dropped = true;
        }
        perf.current.acc = 0;
        perf.current.frames = 0;
      }
    }
    if (!ready.current) {
      ready.current = true;
      onReady();
    }
  });

  return null;
}
