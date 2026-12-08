import { Plane, Vector3 } from "three";

/** Removes the camera-side of the ground (z > 0.15) so the strata read as a cutaway. */
export const CUT_PLANE = new Plane(new Vector3(0, 0, -1), 0.15);
export const CUT = [CUT_PLANE];
export const NO_CUT: Plane[] = [];
