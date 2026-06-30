import { NextRequest } from "next/server";
import { subscribe, getRun, listRunIds } from "@/lib/store";
import type { RunEvent } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

// GET /api/runs/:id/stream — Server-Sent Events. Supports Last-Event-ID replay.
export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  const runId = params.id;
  const run = getRun(runId);
  if (!run) {
    console.warn(`[run ${runId}] stream requested but run was not found`, {
      knownRuns: listRunIds(),
    });
    return new Response("run not found", { status: 404 });
  }
  const fromIndex = Number(req.headers.get("last-event-id") ?? "0") || 0;
  const encoder = new TextEncoder();

  let closeStream = () => {};

  const stream = new ReadableStream({
    start(controller) {
      let index = fromIndex;
      let closed = false;
      let hb: ReturnType<typeof setInterval> | undefined;
      let unsubscribe = () => {};

      closeStream = () => {
        if (closed) return;
        closed = true;
        if (hb) clearInterval(hb);
        unsubscribe();
        req.signal.removeEventListener("abort", closeStream);
        console.info(`[run ${runId}] stream closed`);
        try { controller.close(); } catch {}
      };

      console.info(`[run ${runId}] stream connected`, {
        fromIndex,
        bufferedEvents: run.events.length,
        done: run.done,
      });
      const send = (e: RunEvent) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(`id: ${++index}\ndata: ${JSON.stringify(e)}\n\n`));
        } catch {
          closeStream();
          return;
        }
        console.info(`[run ${runId}] stream sent`, { id: index, type: e.type });
        if (e.type === "done") {
          closeStream();
        }
      };
      const subscription = subscribe(runId, fromIndex, send);
      if (closed) {
        subscription();
        return;
      }
      unsubscribe = subscription;
      // Heartbeat keeps the connection alive through proxies.
      hb = setInterval(() => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(": ping\n\n"));
        } catch {
          closeStream();
        }
      }, 15000);
      req.signal.addEventListener("abort", closeStream);
    },
    cancel() {
      closeStream();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
