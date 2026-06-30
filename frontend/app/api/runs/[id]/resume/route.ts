import { NextRequest, NextResponse } from "next/server";
import { resumeReview, resumeApprove, startTranslateRun } from "@/lib/graph/runner";
import { getRun } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

// POST /api/runs/:id/resume — advance past an interrupt, or kick off translation.
//   { gate: "review",   edits }                         → resume review gate
//   { gate: "approve",  promptText? }                   → resume approve gate
//   { gate: "translate", promptId, sourceText }         → start translate graph
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const runId = params.id;
  const run = getRun(runId);
  if (!run) {
    console.warn(`[run ${runId}] resume requested but run was not found`);
    return NextResponse.json({ error: "run not found" }, { status: 404 });
  }

  const body = await req.json();
  console.info(`[run ${runId}] resume requested`, { gate: body.gate });
  switch (body.gate) {
    case "review":
      resumeReview(runId, body.edits ?? {});
      return NextResponse.json({ ok: true });
    case "approve":
      resumeApprove(runId, body.promptText);
      return NextResponse.json({ ok: true });
    case "translate":
      if (!body.sourceText) {
        return NextResponse.json({ error: "sourceText required" }, { status: 400 });
      }
      const started = startTranslateRun(runId, run.ticket, body.sourceText);
      if (!started.ok) {
        return NextResponse.json({ error: started.error }, { status: 409 });
      }
      return NextResponse.json({ ok: true });
    default:
      return NextResponse.json({ error: "unknown gate" }, { status: 400 });
  }
}
