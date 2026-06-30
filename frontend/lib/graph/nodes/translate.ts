import { callText, MODELS, chunkText, extractJSON } from "@/lib/agents/client";
import {
  translateWithMasterPrompt,
  backTranslatePrompt,
  driftJudgePrompt,
} from "@/lib/agents/prompts/translate.prompt";
import { checkTerminology } from "@/lib/qa/terminology";
import { buildInclusiveRules, checkInclusive } from "@/lib/qa/inclusive";
import { emit } from "@/lib/store";
import type { GraphStateType } from "@/lib/graph/state";
import type { Segment, QaReport, QaFinding } from "@/lib/types";

const MAX_REPAIR_ROUNDS = 2;

function splitNotes(resp: string): { translation: string; notes: string[] } {
  const parts = resp.split("===NOTES===");
  const translation = (parts[0] || "").trim();
  const noteTxt = (parts[1] || "").trim();
  const notes = noteTxt && noteTxt.toLowerCase() !== "none"
    ? noteTxt.split(/\n+/).map((s) => s.replace(/^[-*]\s*/, "").trim()).filter(Boolean)
    : [];
  return { translation, notes };
}

export async function chunker(state: GraphStateType): Promise<Partial<GraphStateType>> {
  const src = state.sourceText ?? "";
  const chunks = chunkText(src);
  const segments: Segment[] = chunks.map((c, i) => ({
    idx: i, sourceText: c, status: "pending", repairRound: 0,
  }));
  emit(state.runId, { type: "stage_status", stage: "translate", status: "running", note: `Translating ${segments.length} segment${segments.length === 1 ? "" : "s"}...` });
  emit(state.runId, { type: "translation_started", segments });
  return { segments };
}

export async function translateSegments(state: GraphStateType): Promise<Partial<GraphStateType>> {
  const system = state.masterPrompt?.text;
  if (!system) {
    emit(state.runId, { type: "stage_status", stage: "translate", status: "error", note: "No master prompt available for translation." });
    emit(state.runId, { type: "error", message: "No master prompt available for translation." });
    return { errors: ["No master prompt available for translation."] };
  }
  const segments = [...state.segments];
  const total = segments.length;
  const errors: string[] = [];

  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    segments[i] = { ...seg, status: "running" };
    emit(state.runId, { type: "segment_done", segment: segments[i] });
    // Rolling context: last 1-2 completed translations keep terms/anaphora coherent.
    const rolling = segments
      .slice(Math.max(0, i - 2), i)
      .map((s) => s.translation)
      .filter(Boolean)
      .join("\n\n");
    try {
      const resp = await callText({
        model: MODELS.translator,
        user: translateWithMasterPrompt(system, state.ticket, seg.sourceText, i, total, rolling),
        maxTokens: 1200,
        thinking: false,
      });
      const { translation, notes } = splitNotes(resp);
      if (!translation) {
        throw new Error(`Translator returned an empty translation for segment ${i + 1}.`);
      }
      segments[i] = { ...seg, translation, notes, status: "done" };
      emit(state.runId, { type: "segment_done", segment: segments[i] });
    } catch (e) {
      const message = (e as Error).message;
      errors.push(message);
      segments[i] = { ...seg, status: "error", notes: [message] };
      emit(state.runId, { type: "segment_done", segment: segments[i] });
      emit(state.runId, { type: "stage_status", stage: "translate", status: "error", note: message });
      emit(state.runId, { type: "error", message });
      break;
    }
  }
  return errors.length > 0 ? { segments, errors } : { segments };
}

export async function qaCritics(state: GraphStateType): Promise<Partial<GraphStateType>> {
  const mined = state.mined;
  const segments = state.segments;
  const termViolations = mined ? checkTerminology(segments, mined.terms) : [];
  const inclusiveRules = mined
    ? buildInclusiveRules(mined.registerProfile, state.ticket.tgtLang)
    : [];
  const inclusiveViolations = checkInclusive(segments, inclusiveRules);

  // Back-translation drift critic on a sample of suspect segments (cheap model).
  const driftFindings: QaFinding[] = [];
  const suspects = segments
    .filter((s) => s.translation && (s.notes?.length ?? 0) > 0)
    .slice(0, 3);
  for (const seg of suspects) {
    try {
      const back = await callText({
        model: MODELS.critic,
        user: backTranslatePrompt(state.ticket, seg.translation!),
        maxTokens: 600,
      });
      const judged = await callText({
        model: MODELS.critic,
        user: driftJudgePrompt(state.ticket.srcLang, seg.sourceText, back),
        maxTokens: 400,
      });
      const verdict = extractJSON<{ drift: boolean; issues: string[] }>(judged);
      if (verdict.drift) {
        for (const issue of verdict.issues || []) {
          driftFindings.push({ type: "drift", segmentIdx: seg.idx, message: issue });
        }
      }
    } catch {
      // Critic failure is non-fatal.
    }
  }

  const report: QaReport = {
    termViolations,
    inclusiveViolations,
    driftFindings,
    repairRound: (state.qa?.repairRound ?? 0),
  };
  emit(state.runId, { type: "qa_report", report });
  return { qa: report };
}

export async function repairSegments(state: GraphStateType): Promise<Partial<GraphStateType>> {
  const system = state.masterPrompt?.text;
  const qa = state.qa;
  if (!system || !qa) return {};
  const flagged = new Set<number>([
    ...qa.termViolations.map((f) => f.segmentIdx),
    ...qa.inclusiveViolations.map((f) => f.segmentIdx),
    ...qa.driftFindings.map((f) => f.segmentIdx),
  ]);
  const segments = [...state.segments];
  const total = segments.length;

  for (const idx of flagged) {
    const seg = segments[idx];
    const issues = [
      ...qa.termViolations, ...qa.inclusiveViolations, ...qa.driftFindings,
    ].filter((f) => f.segmentIdx === idx).map((f) => "- " + f.message).join("\n");
    try {
      const resp = await callText({
        model: MODELS.translator,
        user:
          translateWithMasterPrompt(system, state.ticket, seg.sourceText, idx, total, "") +
          `\n\nThe previous translation had these defects — fix them while keeping everything else:\n${issues}`,
        maxTokens: 1200,
        thinking: false,
      });
      const { translation, notes } = splitNotes(resp);
      segments[idx] = { ...seg, translation, notes, status: "repaired", repairRound: seg.repairRound + 1 };
      emit(state.runId, { type: "segment_done", segment: segments[idx] });
    } catch {
      // keep prior translation on repair failure
    }
  }
  return { segments, qa: { ...qa, repairRound: qa.repairRound + 1 } };
}

export async function finalizer(state: GraphStateType): Promise<Partial<GraphStateType>> {
  if (state.errors.length > 0) {
    emit(state.runId, { type: "stage_status", stage: "translate", status: "error", note: state.errors[state.errors.length - 1] });
  } else {
    emit(state.runId, { type: "stage_status", stage: "translate", status: "done", note: "Translation and QA complete." });
  }
  emit(state.runId, { type: "translation_done", runId: state.runId });
  return {};
}

export function routeAfterTranslate(state: GraphStateType): "qa" | "finalize" {
  return state.errors.length > 0 ? "finalize" : "qa";
}

export function needsRepair(state: GraphStateType): "repair" | "finalize" {
  const qa = state.qa;
  if (!qa) return "finalize";
  const violations =
    qa.termViolations.length + qa.inclusiveViolations.length + qa.driftFindings.length;
  if (violations > 0 && qa.repairRound < MAX_REPAIR_ROUNDS) return "repair";
  return "finalize";
}
