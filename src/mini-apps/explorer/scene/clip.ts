import { Plane, Vector3 } from "three";

/** Opens the south side of the pad (z > 20 m) so the strata read as a cutaway. */
export const CUT_PLANE = new Plane(new Vector3(0, 0, -1), 20);
export const CUT = [CUT_PLANE];
export const NO_CUT: Plane[] = [];
