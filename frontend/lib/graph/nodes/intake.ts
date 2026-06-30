import { normalizeOrgUrl } from "@/lib/security/url";
import { cacheLookup, setRunPrompt } from "@/lib/store";
import { emit } from "@/lib/store";
import type { GraphStateType } from "@/lib/graph/state";

export async function validateTicket(state: GraphStateType): Promise<Partial<GraphStateType>> {
  const t = state.ticket;
  emit(state.runId, { type: "stage_status", stage: "validate", status: "running", note: "Checking job ticket and organization URL..." });
  if (!t.domain?.trim() || !t.orgUrl?.trim() || !t.srcLang?.trim() || !t.tgtLang?.trim()) {
    emit(state.runId, { type: "stage_status", stage: "validate", status: "error", note: "Domain, website, and both languages are required." });
    emit(state.runId, { type: "error", message: "Domain, website, and both languages are required." });
    return { errors: ["Domain, website, and both languages are required."] };
  }
  try {
    const normalized = normalizeOrgUrl(t.orgUrl);
    emit(state.runId, { type: "stage_status", stage: "validate", status: "done", note: `Using ${normalized}` });
    return { ticket: { ...t, orgUrl: normalized } };
  } catch (e) {
    emit(state.runId, { type: "stage_status", stage: "validate", status: "error", note: (e as Error).message });
    emit(state.runId, { type: "error", message: (e as Error).message });
    return { errors: [(e as Error).message] };
  }
}

export async function cacheLookupNode(state: GraphStateType): Promise<Partial<GraphStateType>> {
  emit(state.runId, { type: "stage_status", stage: "cache", status: "running", note: "Looking for a cached master prompt..." });
  const entry = cacheLookup(state.ticket);
  if (entry) {
    setRunPrompt(state.runId, entry.prompt, entry.mined);
    emit(state.runId, { type: "stage_status", stage: "cache", status: "done", note: "Cached prompt found — skipping mining." });
    emit(state.runId, { type: "prompt_ready", prompt: entry.prompt });
    return { cacheHit: true, promptId: entry.promptId, masterPrompt: entry.prompt };
  }
  emit(state.runId, { type: "stage_status", stage: "cache", status: "done", note: "No cached prompt found; mining will start." });
  return { cacheHit: false };
}
