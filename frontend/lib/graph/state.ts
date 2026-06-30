import { Annotation } from "@langchain/langgraph";
import type {
  Ticket,
  MinedAssets,
  MasterPrompt,
  Segment,
  QaReport,
  TermPair,
  RegisterProfile,
} from "@/lib/types";

export interface HumanEdits {
  terms?: TermPair[];
  registerProfile?: RegisterProfile;
  promptText?: string;
}

// Single Annotation.Root for the whole pipeline. Append-only channels use a
// reducer; everything else is last-write-wins (default).
export const GraphState = Annotation.Root({
  ticket: Annotation<Ticket>(),
  runId: Annotation<string>(),

  cacheHit: Annotation<boolean>({ reducer: (_, b) => b, default: () => false }),
  promptId: Annotation<string | undefined>(),

  searchLog: Annotation<string[]>({
    reducer: (a, b) => a.concat(b),
    default: () => [],
  }),

  mined: Annotation<MinedAssets | undefined>(),
  humanEdits: Annotation<HumanEdits | undefined>(),
  masterPrompt: Annotation<MasterPrompt | undefined>(),

  sourceText: Annotation<string | undefined>(),
  segments: Annotation<Segment[]>({ reducer: (_, b) => b, default: () => [] }),
  qa: Annotation<QaReport | undefined>(),

  errors: Annotation<string[]>({
    reducer: (a, b) => a.concat(b),
    default: () => [],
  }),
});

export type GraphStateType = typeof GraphState.State;
