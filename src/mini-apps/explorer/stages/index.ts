/**
 * Stage registry.
 *
 * To add a stage:
 * 1. Create a module that calls registerStage with an id, camera, features, tools, and hotspot anchors.
 * 2. Import that module here.
 * 3. Add placeholder copy under the same id in fallback.json (and seed Firestore).
 *
 * The scene draws whatever StageFeatures describes. A new visual system needs a feature
 * flag plus a scene component. A new tool is registered under tools/ and listed on the stages that show it.
 */
import "./land";
import "./explore";
import "./drill";
import "./complete";
import "./produce";
import "./reclaim";

export { registerStage, stageById, stagesInOrder } from "./registry";
