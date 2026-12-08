import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { CanvasTexture, Mesh, MeshBasicMaterial, SRGBColorSpace } from "three";
import { MAP, esriTileUrl, mapPlanePosition } from "./map";

export function Satellite({ show, onReady }: { show: boolean; onReady: () => void }) {
  const mesh = useRef<Mesh>(null);
  const material = useMemo(
    () =>
      new MeshBasicMaterial({
        color: "#6d7c68",
        transparent: true,
        opacity: 1,
        depthWrite: false,
      }),
    [],
  );
  const shown = useRef(1);

  useEffect(() => {
    let live = true;
    const canvas = document.createElement("canvas");
    canvas.width = MAP.nx * 256;
    canvas.height = MAP.ny * 256;
    const context = canvas.getContext("2d");
    if (!context) {
      onReady();
      return;
    }
    const jobs: Promise<void>[] = [];
    for (let col = 0; col < MAP.nx; col++) {
      for (let row = 0; row < MAP.ny; row++) {
        const url = esriTileUrl(MAP.x0 + col, MAP.y0 + row);
        jobs.push(
          loadImage(url)
            .then((image) => {
              if (live) context.drawImage(image, col * 256, row * 256);
            })
            .catch(() => undefined),
        );
      }
    }
    Promise.all(jobs).then(() => {
      if (!live) return;
      const texture = new CanvasTexture(canvas);
      texture.colorSpace = SRGBColorSpace;
      texture.anisotropy = 8;
      texture.needsUpdate = true;
      material.map = texture;
      material.color.set("#ffffff");
      material.needsUpdate = true;
      onReady();
    });
    return () => {
      live = false;
      material.map?.dispose();
    };
  }, [material, onReady]);

  useFrame((_, dt) => {
    const goal = show ? 1 : 0;
    shown.current += (goal - shown.current) * (1 - Math.exp(-Math.min(dt, 0.05) * 2.2));
    material.opacity = shown.current;
    if (mesh.current) mesh.current.visible = shown.current > 0.02;
  });

  const position = mapPlanePosition();
  return (
    <mesh ref={mesh} position={position} rotation={[-Math.PI / 2, 0, 0]} renderOrder={-1}>
      <planeGeometry args={[MAP.width, MAP.depth]} />
      <primitive object={material} attach="material" />
    </mesh>
  );
}

function loadImage(url: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(url));
    image.src = url;
  });
}
