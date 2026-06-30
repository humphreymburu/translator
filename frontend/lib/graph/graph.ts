import { StateGraph, START, END, MemorySaver } from "@langchain/langgraph";
import { GraphState, type GraphStateType } from "@/lib/graph/state";
import { validateTicket, cacheLookupNode } from "@/lib/graph/nodes/intake";
import { miner, distiller } from "@/lib/graph/nodes/mine";
import { reviewGate, assembler, approveGate, promptReady } from "@/lib/graph/nodes/assemble";
import {
  chunker,
  translateSegments,
  qaCritics,
  repairSegments,
  finalizer,
  needsRepair,
  routeAfterTranslate,
} from "@/lib/graph/nodes/translate";

// Shared in-process checkpointer so interrupts resume across HTTP requests
// within one server instance. Swap for PostgresSaver in production.
const graphGlobal = globalThis as typeof globalThis & {
  __translatorCheckpointer?: MemorySaver;
};

const checkpointer = graphGlobal.__translatorCheckpointer ??= new MemorySaver();

function routeAfterValidate(state: GraphStateType): "cacheLookup" | typeof END {
  return state.errors.length > 0 ? END : "cacheLookup";
}
function routeAfterCache(state: GraphStateType): "miner" | "promptReady" {
  return state.cacheHit ? "promptReady" : "miner";
}

// --- Graph 1: mine → review → assemble → approve → (cached) prompt ---
const promptBuilder = new StateGraph(GraphState)
  .addNode("validateTicket", validateTicket)
  .addNode("cacheLookup", cacheLookupNode)
  .addNode("miner", miner)
  .addNode("distiller", distiller)
  .addNode("reviewGate", reviewGate)
  .addNode("assembler", assembler)
  .addNode("approveGate", approveGate)
  .addNode("promptReady", promptReady)
  .addEdge(START, "validateTicket")
  .addConditionalEdges("validateTicket", routeAfterValidate, {
    cacheLookup: "cacheLookup",
    [END]: END,
  })
  .addConditionalEdges("cacheLookup", routeAfterCache, {
    miner: "miner",
    promptReady: "promptReady",
  })
  .addEdge("miner", "distiller")
  .addEdge("distiller", "reviewGate")
  .addEdge("reviewGate", "assembler")
  .addEdge("assembler", "approveGate")
  .addEdge("approveGate", "promptReady")
  .addEdge("promptReady", END);

export const promptGraph = promptBuilder.compile({ checkpointer });

// --- Graph 2: chunk → translate → QA → (repair loop) → finalize ---
const translateBuilder = new StateGraph(GraphState)
  .addNode("chunker", chunker)
  .addNode("translateSegments", translateSegments)
  .addNode("qaCritics", qaCritics)
  .addNode("repairSegments", repairSegments)
  .addNode("finalizer", finalizer)
  .addEdge(START, "chunker")
  .addEdge("chunker", "translateSegments")
  .addConditionalEdges("translateSegments", routeAfterTranslate, {
    qa: "qaCritics",
    finalize: "finalizer",
  })
  .addConditionalEdges("qaCritics", needsRepair, {
    repair: "repairSegments",
    finalize: "finalizer",
  })
  .addEdge("repairSegments", "qaCritics")
  .addEdge("finalizer", END);

export const translateGraph = translateBuilder.compile({ checkpointer });
