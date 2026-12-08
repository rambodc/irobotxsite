import type { CameraPose } from "../types";

const EARTH_RADIUS = 6378137;
const LAT = (55.6 * Math.PI) / 180;

/** Esri World Imagery window. Christina Lake (tile 49, 80 at zoom 8) is the pad origin. */
export const MAP = {
  z: 8,
  x0: 45,
  y0: 77,
  nx: 8,
  ny: 5,
};

/** Ground size of one Web Mercator tile at this latitude, in metres. */
export function tileGroundMetres(zoom = MAP.z, latitude = LAT) {
  return (Math.cos(latitude) * 2 * Math.PI * EARTH_RADIUS) / 2 ** zoom;
}

export function mapSize() {
  const tile = tileGroundMetres();
  return { tile, width: MAP.nx * tile, depth: MAP.ny * tile };
}

/** East / south offset of a zoom-8 tile center from Christina Lake, in metres. */
export function placeOnMap(tileX: number, tileY: number, y = 8): [number, number, number] {
  const tile = tileGroundMetres();
  const col = tileX - MAP.x0 + 0.5;
  const row = tileY - MAP.y0 + 0.5;
  const chrisCol = 49 - MAP.x0 + 0.5;
  const chrisRow = 80 - MAP.y0 + 0.5;
  return [(col - chrisCol) * tile, y, (row - chrisRow) * tile];
}

/** Center of the imagery plane so Christina Lake sits on the well pad. */
export function mapPlanePosition(y = 0): [number, number, number] {
  const { tile } = mapSize();
  const east = (MAP.nx / 2 - (49 - MAP.x0 + 0.5)) * tile;
  const south = (MAP.ny / 2 - (80 - MAP.y0 + 0.5)) * tile;
  return [east, y, south];
}

function satelliteAltitude() {
  const { depth } = mapSize();
  return (depth / 2) / Math.tan((38 / 2) * (Math.PI / 180)) * 0.96;
}

const altitude = satelliteAltitude();

export const SATELLITE_POSE: CameraPose = {
  position: [0, altitude, altitude * 0.012],
  target: [0, 0, 0],
};

/** Mid-descent: a few kilometres up, where the pad starts to read on the imagery. */
export const ZOOM_POSE: CameraPose = {
  position: [180, 1700, 1500],
  target: [60, 0, 0],
};

export function esriTileUrl(x: number, y: number, zoom = MAP.z) {
  return `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${zoom}/${y}/${x}`;
}

/** Higher-zoom patch around the pad so the ground still reads at a few hundred metres. */
export const INSET = { z: 15, n: 6 };

export function insetOrigin() {
  const scale = 2 ** (INSET.z - MAP.z);
  return {
    x: 49 * scale + scale / 2 - INSET.n / 2,
    y: 80 * scale + scale / 2 - INSET.n / 2,
  };
}

export function insetSize() {
  const tile = tileGroundMetres(INSET.z);
  return { tile, width: INSET.n * tile, depth: INSET.n * tile };
}
