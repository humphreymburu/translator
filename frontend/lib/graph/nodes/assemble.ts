import { interrupt } from "@langchain/langgraph";
import { callText, MODELS, sha1 } from "@/lib/agents/client";
import { assemblerPrompt } from "@/lib/agents/prompts/assembler.prompt";
import { emit, cacheStore, setRunPrompt } from "@/lib/store";
import type { GraphStateType, HumanEdits } from "@/lib/graph/state";
import type { MasterPrompt } from "@/lib/types";

// First human gate: pause for the user to review/edit mined assets.
export async function reviewGate(state: GraphStateType): Promise<Partial<GraphStateType>> {
  emit(state.runId, { type: "stage_status", stage: "review", status: "running", note: "Waiting for mined asset review..." });
  emit(state.runId, { type: "interrupt", gate: "review", payload: state.mined });
  const resume = interrupt({ gate: "review", mined: state.mined }) as HumanEdits | undefined;

  if (!resume || !state.mined) return {};
  const mined = { ...state.mined };
  if (resume.terms) mined.terms = resume.terms;
  if (resume.registerProfile) mined.registerProfile = resume.registerProfile;
  emit(state.runId, { type: "stage_status", stage: "review", status: "done", note: "Mined assets approved." });
  return { mined, humanEdits: resume };
}

export async function assembler(state: GraphStateType): Promise<Partial<GraphStateType>> {
  if (!state.mined) return { errors: ["No mined assets to assemble from."] };
  emit(state.runId, { type: "stage_status", stage: "assemble", status: "running", note: "Distilling assets into the master prompt…" });
  try {
    const text = (await callText({
      model: MODELS.assembler,
      user: assemblerPrompt(state.ticket, state.mined),
      maxTokens: 1800,
    })).trim();
    const prompt: MasterPrompt = { text, version: 1, hash: sha1(text) };
    emit(state.runId, { type: "stage_status", stage: "assemble", status: "done", note: `Master prompt ready (${text.split(/\s+/).length} words).` });
    return { masterPrompt: prompt };
  } catch (e) {
    emit(state.runId, { type: "stage_status", stage: "assemble", status: "error", note: (e as Error).message });
    return { errors: ["Assembly failed: " + (e as Error).message] };
  }
}

// Second human gate: approve or edit the master prompt before it is used/cached.
export async function approveGate(state: GraphStateType): Promise<Partial<GraphStateType>> {
  if (!state.masterPrompt) return {};
  emit(state.runId, { type: "stage_status", stage: "approve", status: "running", note: "Waiting for master prompt approval..." });
  emit(state.runId, { type: "interrupt", gate: "approve", payload: state.masterPrompt });
  const resume = interrupt({ gate: "approve", prompt: state.masterPrompt }) as
    | { promptText?: string }
    | undefined;

  let prompt = state.masterPrompt;
  if (resume?.promptText && resume.promptText.trim() !== prompt.text) {
    prompt = { text: resume.promptText.trim(), version: prompt.version + 1, hash: sha1(resume.promptText.trim()) };
  }
  const promptId = "prm_" + sha1(prompt.text + state.runId);
  cacheStore(state.ticket, promptId, prompt, state.mined);
  setRunPrompt(state.runId, prompt, state.mined);
  emit(state.runId, { type: "stage_status", stage: "approve", status: "done", note: "Master prompt approved and cached." });
  emit(state.runId, { type: "prompt_ready", prompt });
  return { masterPrompt: prompt, promptId };
}

export function promptReady(): Partial<GraphStateType> {
  // Join point for cache-hit and freshly-assembled paths.
  return {};
}
