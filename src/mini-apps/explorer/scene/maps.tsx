import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import {
  LinearSRGBColorSpace,
  RepeatWrapping,
  SRGBColorSpace,
  Texture,
  TextureLoader,
} from "three";

export type MapSet = { map: Texture; normalMap: Texture; roughnessMap: Texture };

type Maps = { gravel: MapSet; steel: MapSet };

const MapsContext = createContext<Maps | null>(null);

export function useSurfaceMaps() {
  return useContext(MapsContext);
}

/** WebP PBR sets, fetched only after the 3D scene mounts. */
export function MapsProvider({ children }: { children: ReactNode }) {
  const [maps, setMaps] = useState<Maps | null>(null);
  useEffect(() => {
    let live = true;
    const loader = new TextureLoader();
    const load = (name: string, color: boolean) =>
      loader.loadAsync(`/explorer/${name}.webp`).then((texture) => {
        texture.colorSpace = color ? SRGBColorSpace : LinearSRGBColorSpace;
        texture.wrapS = RepeatWrapping;
        texture.wrapT = RepeatWrapping;
        texture.anisotropy = 8;
        return texture;
      });
    Promise.all([
      load("gravel_diff", true),
      load("gravel_nor", false),
      load("gravel_rough", false),
      load("steel_diff", true),
      load("steel_nor", false),
      load("steel_rough", false),
    ])
      .then(([gMap, gNor, gRough, sMap, sNor, sRough]) => {
        if (!live) return;
        for (const texture of [gMap, gNor, gRough]) texture.repeat.set(22, 16);
        for (const texture of [sMap, sNor, sRough]) texture.repeat.set(2, 2);
        setMaps({
          gravel: { map: gMap, normalMap: gNor, roughnessMap: gRough },
          steel: { map: sMap, normalMap: sNor, roughnessMap: sRough },
        });
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);
  return <MapsContext.Provider value={maps}>{children}</MapsContext.Provider>;
}
