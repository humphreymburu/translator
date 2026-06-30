import { NextRequest, NextResponse } from "next/server";
import { createRun } from "@/lib/store";
import { startPromptRun } from "@/lib/graph/runner";
import type { Ticket } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

// POST /api/runs — create a thread and start the prompt pipeline (fire-and-forget).
export async function POST(req: NextRequest) {
  const body = (await req.json()) as Partial<Ticket>;
  if (!body.domain || !body.orgUrl || !body.srcLang || !body.tgtLang) {
    return NextResponse.json({ error: "domain, orgUrl, srcLang, tgtLang are required" }, { status: 400 });
  }
  const ticket: Ticket = {
    domain: body.domain,
    orgUrl: body.orgUrl,
    srcLang: body.srcLang,
    tgtLang: body.tgtLang,
    locale: body.locale ?? "",
    force: body.force ?? false,
  };
  const runId = "run_" + Math.random().toString(36).slice(2, 10);
  createRun(runId, ticket);
  startPromptRun(runId, ticket);
  return NextResponse.json({ runId });
}
