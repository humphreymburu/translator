import { Command } from "@langchain/langgraph";
import { promptGraph, translateGraph } from "@/lib/graph/graph";
import { emit, cacheLookupForUse, getRun } from "@/lib/store";
import type { Ticket } from "@/lib/types";
import type { HumanEdits } from "@/lib/graph/state";

// LangGraph stops automatically at an interrupt() or END. We drive the graph in
// the background; each emit() inside a node pushes an SSE event. We never await
// completion in the request handler — the run continues server-side.

const config = (threadId: string) => ({ configurable: { thread_id: threadId } });

export function startPromptRun(runId: string, ticket: Ticket): void {
  console.info(`[run ${runId}] prompt run starting`);
  void drive(promptGraph.stream({ ticket, runId }, config(runId)), runId);
}

export function resumeReview(runId: string, edits: HumanEdits): void {
  console.info(`[run ${runId}] review resume starting`);
  void drive(
    promptGraph.stream(new Command({ resume: edits }), config(runId)),
    runId,
  );
}

export function resumeApprove(runId: string, promptText?: string): void {
  console.info(`[run ${runId}] approve resume starting`);
  void drive(
    promptGraph.stream(new Command({ resume: { promptText } }), config(runId)),
    runId,
  );
}

export function startTranslateRun(runId: string, ticket: Ticket, sourceText: string): { ok: true } | { ok: false; error: string } {
  console.info(`[run ${runId}] translate run starting`);
  const run = getRun(runId);
  const entry = cacheLookupForUse(ticket);
  const masterPrompt = run?.prompt ?? entry?.prompt;
  const mined = run?.mined ?? entry?.mined;
  if (!masterPrompt) {
    const error = "No approved master prompt is ready for this job yet.";
    emit(runId, { type: "error", message: error });
    return { ok: false, error };
  }
  void drive(
    translateGraph.stream(
      { ticket, runId, masterPrompt, mined, sourceText },
      config(`${runId}:translate:${Date.now()}`),
    ),
    runId,
  );
  return { ok: true };
}

// Consume the async stream so nodes execute; surface fatal errors as events.
async function drive(streamPromise: Promise<AsyncIterable<unknown>>, runId: string): Promise<void> {
  try {
    const stream = await streamPromise;
    console.info(`[run ${runId}] graph stream opened`);
    for await (const _ of stream) {
      // State updates are emitted from inside nodes; nothing to do per chunk.
    }
    console.info(`[run ${runId}] graph stream completed`);
  } catch (e) {
    console.error(`[run ${runId}] graph stream failed`, e);
    emit(runId, { type: "error", message: (e as Error).message });
  }
}
