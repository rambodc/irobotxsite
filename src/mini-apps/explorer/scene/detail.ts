/** 0 at regional altitude, 1 once the camera is low enough to read the pad. */
export const siteDetail = { current: 0 };

export function detailFromHeight(height: number) {
  const low = 650;
  const high = 4200;
  if (height >= high) return 0;
  if (height <= low) return 1;
  const t = (height - low) / (high - low);
  const smooth = t * t * (3 - 2 * t);
  return 1 - smooth;
}
