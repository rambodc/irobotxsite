/**
 * Tool registry.
 * To add a tool: register it here, then list its id on the stages that should show it.
 */
import { registerTool } from "./registry";
import { CutawayTool } from "./CutawayTool";
import { DrillTool } from "./DrillTool";
import { FlowTool } from "./FlowTool";
import { MethodTool } from "./MethodTool";
import { TimelineTool } from "./TimelineTool";

registerTool({ id: "cutaway", Component: CutawayTool });
registerTool({ id: "drill", Component: DrillTool });
registerTool({ id: "flow", Component: FlowTool });
registerTool({ id: "timeline", Component: TimelineTool });
registerTool({ id: "method", Component: MethodTool });

export { toolsFor } from "./registry";
