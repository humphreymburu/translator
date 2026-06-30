"use client";

import { useEffect, useRef, useState } from "react";
import type { RunEvent, MinedAssets, MasterPrompt, Segment, QaReport } from "@/lib/types";

export interface StageState {
  status: "idle" | "running" | "done" | "error";
  note?: string;
}

export interface RunState {
  streamStatus: "connecting" | "open" | "reconnecting" | "closed";
  translationStatus: "idle" | "running" | "done" | "error";
  stages: Record<string, StageState>;
  searchLog: { index: number; total: number; query: string }[];
  mined?: MinedAssets;
  prompt?: MasterPrompt;
  segments: Segment[];
  qa?: QaReport;
  gate?: "review" | "approve";
  error?: string;
  lastEvent?: string;
  lastEventAt?: number;
  done: boolean;
}

const initial: RunState = {
  streamStatus: "connecting",
  translationStatus: "idle",
  stages: {},
  searchLog: [],
  segments: [],
  done: false,
};

export function useRunStream(runId: string | null): RunState {
  const [state, setState] = useState<RunState>(initial);
  const esRef = useRef<EventSource | null>(null);

  useEffect(() => {
    if (!runId) return;
    setState(initial);
    const es = new EventSource(`/api/runs/${runId}/stream`);
    esRef.current = es;

    es.onopen = () => {
      console.info(`[run ${runId}] stream open`);
      setState((prev) => ({ ...prev, streamStatus: "open" }));
    };

    es.onmessage = (msg) => {
      try {
        const e = JSON.parse(msg.data) as RunEvent;
        console.info(`[run ${runId}] event`, e);
        setState((prev) => reduce(prev, e));
        if (e.type === "done") {
          es.close();
          esRef.current = null;
        }
      } catch (err) {
        console.error(`[run ${runId}] could not parse stream event`, err, msg.data);
        setState((prev) => ({ ...prev, error: "Could not parse a run progress event." }));
      }
    };
    es.onerror = (err) => {
      console.warn(`[run ${runId}] stream reconnecting`, err);
      setState((prev) => ({ ...prev, streamStatus: "reconnecting" }));
    };

    return () => {
      es.close();
      setState((prev) => ({ ...prev, streamStatus: "closed" }));
    };
  }, [runId]);

  return state;
}

function reduce(s: RunState, e: RunEvent): RunState {
  const next = {
    ...s,
    streamStatus: e.type === "done" ? "closed" as const : "open" as const,
    lastEvent: e.type,
    lastEventAt: Date.now(),
  };
  switch (e.type) {
    case "stage_status":
      if ((e.stage === s.gate) && e.status === "done") {
        return { ...next, gate: undefined, stages: { ...s.stages, [e.stage]: { status: e.status, note: e.note } } };
      }
      return { ...next, stages: { ...s.stages, [e.stage]: { status: e.status, note: e.note } } };
    case "search_logged":
      return { ...next, searchLog: [...s.searchLog, { index: e.index, total: e.total, query: e.query }] };
    case "mined_ready":
      return { ...next, mined: e.mined };
    case "interrupt":
      if (e.gate === "review") {
        return { ...next, gate: e.gate, mined: e.payload as MinedAssets };
      }
      return { ...next, gate: e.gate, prompt: e.payload as MasterPrompt };
    case "prompt_ready":
      return { ...next, prompt: e.prompt, gate: undefined };
    case "translation_started":
      return { ...next, translationStatus: "running", segments: e.segments, qa: undefined, error: undefined, done: false };
    case "segment_done": {
      const segments = [...s.segments];
      const i = segments.findIndex((x) => x.idx === e.segment.idx);
      if (i >= 0) segments[i] = e.segment; else segments.push(e.segment);
      segments.sort((a, b) => a.idx - b.idx);
      return { ...next, segments };
    }
    case "qa_report":
      return { ...next, qa: e.report };
    case "translation_done":
      return { ...next, translationStatus: s.error ? "error" : "done", done: true };
    case "error":
      return { ...next, error: e.message, translationStatus: s.translationStatus === "running" ? "error" : s.translationStatus };
    case "done":
      return { ...next, done: true };
    default:
      return next;
  }
}
