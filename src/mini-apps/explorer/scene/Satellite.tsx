import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { CanvasTexture, Mesh, MeshBasicMaterial, SRGBColorSpace } from "three";
import { CUT, NO_CUT } from "./clip";
import { INSET, MAP, esriTileUrl, insetOrigin, insetSize, mapPlanePosition, mapSize } from "./map";

export function Satellite({
  show,
  cutaway,
  onReady,
}: {
  show: boolean;
  cutaway: boolean;
  onReady: () => void;
}) {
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
  const insetMaterial = useMemo(
    () =>
      new MeshBasicMaterial({
        color: "#6d7c68",
        transparent: true,
        opacity: 1,
        depthWrite: true,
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
    const insetCanvas = document.createElement("canvas");
    insetCanvas.width = INSET.n * 256;
    insetCanvas.height = INSET.n * 256;
    const insetContext = insetCanvas.getContext("2d");
    const origin = insetOrigin();
    if (insetContext) {
      for (let col = 0; col < INSET.n; col++) {
        for (let row = 0; row < INSET.n; row++) {
          const url = esriTileUrl(origin.x + col, origin.y + row, INSET.z);
          jobs.push(
            loadImage(url)
              .then((image) => {
                if (live) insetContext.drawImage(image, col * 256, row * 256);
              })
              .catch(() => undefined),
          );
        }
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
      if (insetContext) {
        const insetTexture = new CanvasTexture(insetCanvas);
        insetTexture.colorSpace = SRGBColorSpace;
        insetTexture.anisotropy = 8;
        insetTexture.needsUpdate = true;
        insetMaterial.map = insetTexture;
        insetMaterial.color.set("#ffffff");
        insetMaterial.needsUpdate = true;
      }
      onReady();
    });
    return () => {
      live = false;
      material.map?.dispose();
      insetMaterial.map?.dispose();
    };
  }, [insetMaterial, material, onReady]);

  useEffect(() => {
    material.clippingPlanes = cutaway ? CUT : NO_CUT;
    insetMaterial.clippingPlanes = cutaway ? CUT : NO_CUT;
  }, [cutaway, material, insetMaterial]);

  useFrame((_, dt) => {
    const goal = show ? 1 : 0;
    shown.current += (goal - shown.current) * (1 - Math.exp(-Math.min(dt, 0.05) * 2.2));
    material.opacity = shown.current;
    if (mesh.current) mesh.current.visible = shown.current > 0.02;
  });

  const position = mapPlanePosition();
  const { width, depth } = mapSize();
  const inset = insetSize();
  return (
    <group>
      <mesh ref={mesh} position={position} rotation={[-Math.PI / 2, 0, 0]} renderOrder={-1}>
        <planeGeometry args={[width, depth]} />
        <primitive object={material} attach="material" />
      </mesh>
      <mesh position={[0, 0.08, 0]} rotation={[-Math.PI / 2, 0, 0]} renderOrder={-1}>
        <planeGeometry args={[inset.width, inset.depth]} />
        <primitive object={insetMaterial} attach="material" />
      </mesh>
    </group>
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
