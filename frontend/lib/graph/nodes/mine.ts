import { callText, callWithSearch, extractJSON } from "@/lib/agents/client";
import { MODELS } from "@/lib/agents/client";
import { minedJSONPrompt, minerResearchPrompt } from "@/lib/agents/prompts/miner.prompt";
import { emit } from "@/lib/store";
import type { GraphStateType } from "@/lib/graph/state";
import type { MinedAssets, RegisterProfile } from "@/lib/types";

const EMPTY_PROFILE: RegisterProfile = { diplomatic: [], inclusive: [], emotional: [] };

function normalizeMined(parsed: Partial<MinedAssets>, raw?: string): MinedAssets {
  return {
    versions: parsed.versions ?? [],
    terms: parsed.terms ?? [],
    style: parsed.style ?? [],
    mechanics: parsed.mechanics ?? [],
    registerProfile: { ...EMPTY_PROFILE, ...(parsed.registerProfile ?? {}) },
    exemplars: parsed.exemplars ?? [],
    confidence: parsed.confidence ?? "low",
    confidenceReason: parsed.confidenceReason ?? "",
    sources: parsed.sources ?? [],
    raw,
  };
}

async function repairMinedJSON(raw: string): Promise<Partial<MinedAssets>> {
  const repaired = await callText({
    model: MODELS.miner,
    maxTokens: 2500,
    responseMimeType: "application/json",
    thinking: false,
    user: [
      "Repair the following malformed mining output into one valid JSON object.",
      "Use only facts present in the malformed text. Do not invent sources, terms, or examples.",
      "If a field cannot be recovered, use an empty array or a low confidence reason.",
      "Return ONLY JSON with this schema:",
      '{"versions":[".."],"terms":[{"source":"..","target":"..","note":"..","keepUntranslated":false}],"style":["Rule: .."],"mechanics":["Rule: .."],"registerProfile":{"diplomatic":["Rule: .."],"inclusive":["Rule: .."],"emotional":["Rule: .."]},"exemplars":[{"source":"..","target":"..","type":".."}],"confidence":"low","confidenceReason":"..","sources":[".."]}',
      "",
      "Malformed output:",
      raw,
    ].join("\n"),
  });
  return extractJSON<Partial<MinedAssets>>(repaired);
}

async function structureMinedJSON(state: GraphStateType, notes: string): Promise<string> {
  try {
    return await callText({
      model: MODELS.miner,
      user: minedJSONPrompt(state.ticket, notes),
      maxTokens: 3000,
      responseMimeType: "application/json",
      thinking: false,
    });
  } catch (e) {
    const message = (e as Error).message;
    if (!message.includes("response mime type") && !message.includes("responseMimeType")) {
      throw e;
    }
    console.warn(`[run ${state.runId}] JSON response MIME unsupported; retrying plain text JSON`, {
      model: MODELS.miner,
      error: message,
    });
    return callText({
      model: MODELS.miner,
      user: minedJSONPrompt(state.ticket, notes),
      maxTokens: 3000,
      thinking: false,
    });
  }
}

export async function miner(state: GraphStateType): Promise<Partial<GraphStateType>> {
  const { runId } = state;
  emit(runId, { type: "stage_status", stage: "discover", status: "running", note: "Searching the site for published translations…" });

  let searchIndex = 0;
  let notes = "";
  let raw = "";
  try {
    notes = await callWithSearch({
      model: MODELS.search,
      user: minerResearchPrompt(state.ticket),
      maxTokens: 2500,
      maxSearches: 3,
      onSearch: (query) => {
        searchIndex += 1;
        emit(runId, { type: "search_logged", index: searchIndex, total: 3, query, outcome: "searched" });
      },
    });
    console.info(`[run ${runId}] mining research notes`, {
      model: MODELS.search,
      chars: notes.length,
      preview: notes.slice(0, 500),
    });
    raw = await structureMinedJSON(state, notes);
    console.info(`[run ${runId}] mining structured JSON`, {
      model: MODELS.miner,
      chars: raw.length,
      preview: raw.slice(0, 500),
    });
  } catch (e) {
    emit(runId, { type: "stage_status", stage: "discover", status: "error", note: (e as Error).message });
    return { errors: ["Mining failed: " + (e as Error).message] };
  }

  let mined: MinedAssets;
  try {
    const parsed = extractJSON<Partial<MinedAssets>>(raw);
    mined = normalizeMined(parsed);
  } catch (parseError) {
    console.warn(`[run ${runId}] mining JSON parse failed; attempting repair`, {
      error: (parseError as Error).message,
      chars: raw.length,
      preview: raw.slice(0, 700),
    });
    try {
      const parsed = await repairMinedJSON(raw);
      mined = normalizeMined(parsed, raw);
      mined.confidenceReason ||= "Recovered from malformed search output; review before assembly.";
    } catch (repairError) {
      console.warn(`[run ${runId}] mining JSON repair failed`, {
        error: (repairError as Error).message,
      });
    // Degrade gracefully — never crash the graph on malformed JSON.
      mined = {
        versions: [], terms: [], style: [], mechanics: [], registerProfile: EMPTY_PROFILE,
        exemplars: [], confidence: "low",
        confidenceReason: "Agent returned malformed JSON and repair failed; review and edit before assembly.",
        sources: [], raw,
      };
    }
  }

  console.info(`[run ${runId}] mining corpus`, {
    versions: mined.versions.length,
    sources: mined.sources.length,
    terms: mined.terms.length,
    style: mined.style.length,
    mechanics: mined.mechanics.length,
    exemplars: mined.exemplars.length,
    registerProfile: {
      diplomatic: mined.registerProfile.diplomatic.length,
      inclusive: mined.registerProfile.inclusive.length,
      emotional: mined.registerProfile.emotional.length,
    },
    confidence: mined.confidence,
    confidenceReason: mined.confidenceReason,
    corpus: mined,
  });

  emit(runId, { type: "stage_status", stage: "discover", status: "done", note: `${mined.terms.length} terms · confidence ${mined.confidence}` });
  emit(runId, { type: "mined_ready", mined });
  return { mined };
}

// Distiller: dedupe terms, flag missing targets. Pure code here (cheap).
export async function distiller(state: GraphStateType): Promise<Partial<GraphStateType>> {
  const mined = state.mined;
  if (!mined) return {};
  const seen = new Set<string>();
  const terms = mined.terms.filter((t) => {
    const k = t.source.toLowerCase();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  return { mined: { ...mined, terms } };
}
