import type { CameraPose } from "../types";

/** Esri World Imagery tile window at zoom 8. Christina Lake is the origin of the 3D site. */
export const MAP = {
  z: 8,
  x0: 45,
  y0: 77,
  nx: 8,
  ny: 5,
  width: 336,
  depth: 210,
};

function tileSize() {
  return MAP.width / MAP.nx;
}

/** East / south offset of a zoom-8 tile center from Christina Lake. */
export function placeOnMap(tileX: number, tileY: number, y = 5): [number, number, number] {
  const tile = tileSize();
  const col = tileX - MAP.x0 + 0.5;
  const row = tileY - MAP.y0 + 0.5;
  const chrisCol = 49 - MAP.x0 + 0.5;
  const chrisRow = 80 - MAP.y0 + 0.5;
  return [(col - chrisCol) * tile, y, (row - chrisRow) * tile];
}

/** Center of the imagery plane so Christina Lake sits on the well pad. */
export function mapPlanePosition(y = -0.55): [number, number, number] {
  const tile = tileSize();
  const east = (MAP.nx / 2 - (49 - MAP.x0 + 0.5)) * tile;
  const south = (MAP.ny / 2 - (80 - MAP.y0 + 0.5)) * tile;
  return [east, y, south];
}

export const SATELLITE_POSE: CameraPose = {
  position: [0, 300, 8],
  target: [0, 0, 0],
};

export const ZOOM_POSE: CameraPose = {
  position: [28, 120, 70],
  target: [0, 2, -4],
};

export function esriTileUrl(x: number, y: number) {
  return `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${MAP.z}/${y}/${x}`;
}
