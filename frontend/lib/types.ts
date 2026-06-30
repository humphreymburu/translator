// Shared types used across the graph, API, and UI.

export interface Ticket {
  domain: string;
  orgUrl: string;
  srcLang: string;
  tgtLang: string;
  locale: string;
  force?: boolean;
}

export interface TermPair {
  source: string;
  target: string;
  note?: string;
  keepUntranslated?: boolean;
  edited?: boolean;
}

export interface RegisterProfile {
  diplomatic: string[];
  inclusive: string[];
  emotional: string[];
}

export interface Exemplar {
  source: string;
  target: string;
  type?: string;
}

export interface MinedAssets {
  versions: string[];
  terms: TermPair[];
  style: string[];
  mechanics: string[];
  registerProfile: RegisterProfile;
  exemplars: Exemplar[];
  confidence: "high" | "medium" | "low";
  confidenceReason: string;
  sources: string[];
  raw?: string; // populated when JSON parse fell back
}

export interface MasterPrompt {
  text: string;
  version: number;
  hash: string;
}

export type SegmentStatus = "pending" | "running" | "done" | "repaired" | "error";

export interface Segment {
  idx: number;
  sourceText: string;
  translation?: string;
  notes?: string[];
  status: SegmentStatus;
  repairRound: number;
}

export interface QaFinding {
  type: "terminology" | "inclusive" | "drift";
  segmentIdx: number;
  message: string;
}

export interface QaReport {
  termViolations: QaFinding[];
  inclusiveViolations: QaFinding[];
  driftFindings: QaFinding[];
  repairRound: number;
}

// Events streamed over SSE to the UI.
export type RunEvent =
  | { type: "stage_status"; stage: string; status: "running" | "done" | "error"; note?: string }
  | { type: "search_logged"; index: number; total: number; query: string; outcome: string }
  | { type: "mined_ready"; mined: MinedAssets }
  | { type: "interrupt"; gate: "review" | "approve"; payload: unknown }
  | { type: "prompt_ready"; prompt: MasterPrompt }
  | { type: "translation_started"; segments: Segment[] }
  | { type: "segment_done"; segment: Segment }
  | { type: "qa_report"; report: QaReport }
  | { type: "translation_done"; runId: string }
  | { type: "error"; message: string }
  | { type: "done"; runId: string };
