import type { RunEvent, MasterPrompt, Ticket, MinedAssets } from "@/lib/types";

// In-memory backplane so the app boots with zero infra. For production /
// multi-instance / serverless, replace `runs` + `bus` with Postgres
// (LangGraph PostgresSaver) + Redis pub/sub, and `promptCache` with the
// `prompts` table. The interfaces below are the seams to swap at.

type Listener = (e: RunEvent) => void;

interface RunRecord {
  id: string;
  ticket: Ticket;
  events: RunEvent[]; // replay buffer for reconnecting SSE clients
  listeners: Set<Listener>;
  done: boolean;
  prompt?: MasterPrompt;
  mined?: MinedAssets;
}

interface CacheEntry {
  promptId: string;
  prompt: MasterPrompt;
  ticket: Ticket;
  mined?: MinedAssets;
  createdAt: number;
  usageCount: number;
}

const storeGlobal = globalThis as typeof globalThis & {
  __translatorRuns?: Map<string, RunRecord>;
  __translatorPromptCache?: Map<string, CacheEntry>;
};

const runs = storeGlobal.__translatorRuns ??= new Map<string, RunRecord>();
const promptCache = storeGlobal.__translatorPromptCache ??= new Map<string, CacheEntry>();

export function createRun(id: string, ticket: Ticket): RunRecord {
  const rec: RunRecord = { id, ticket, events: [], listeners: new Set(), done: false };
  runs.set(id, rec);
  return rec;
}

export function getRun(id: string): RunRecord | undefined {
  return runs.get(id);
}

export function listRunIds(): string[] {
  return [...runs.keys()];
}

export function emit(id: string, e: RunEvent): void {
  const rec = runs.get(id);
  if (!rec) return;
  console.info(`[run ${id}] ${e.type}`, e);
  rec.events.push(e);
  if (e.type === "done") rec.done = true;
  for (const l of rec.listeners) l(e);
}

// SSE subscription: replays buffered events from `fromIndex`, then streams live.
export function subscribe(id: string, fromIndex: number, listener: Listener): () => void {
  const rec = runs.get(id);
  if (!rec) return () => {};
  for (let i = fromIndex; i < rec.events.length; i++) listener(rec.events[i]);
  rec.listeners.add(listener);
  return () => rec.listeners.delete(listener);
}

// --- Prompt cache (mining is once-per-org) ---

export function cacheKey(t: Ticket): string {
  const host = t.orgUrl.replace(/^https?:\/\//, "").replace(/^www\./, "").split("/")[0];
  return [host, t.domain, t.srcLang, t.tgtLang, t.locale].join("__").toLowerCase();
}

const THIRTY_DAYS = 30 * 24 * 60 * 60 * 1000;

export function cacheLookup(t: Ticket): CacheEntry | undefined {
  if (t.force) return undefined;
  return cacheLookupForUse(t);
}

export function cacheLookupForUse(t: Ticket): CacheEntry | undefined {
  const entry = promptCache.get(cacheKey(t));
  if (!entry) return undefined;
  if (Date.now() - entry.createdAt > THIRTY_DAYS) return undefined;
  return entry;
}

export function cacheStore(t: Ticket, promptId: string, prompt: MasterPrompt, mined?: MinedAssets): void {
  promptCache.set(cacheKey(t), {
    promptId,
    prompt,
    ticket: t,
    mined,
    createdAt: Date.now(),
    usageCount: 0,
  });
}

export function setRunPrompt(id: string, prompt: MasterPrompt, mined?: MinedAssets): void {
  const rec = runs.get(id);
  if (!rec) return;
  rec.prompt = prompt;
  rec.mined = mined;
}

export function getPromptById(promptId: string): CacheEntry | undefined {
  for (const entry of promptCache.values()) if (entry.promptId === promptId) return entry;
  return undefined;
}

export function listCachedForOrg(orgUrl: string): CacheEntry[] {
  const host = orgUrl.replace(/^https?:\/\//, "").replace(/^www\./, "").split("/")[0].toLowerCase();
  return [...promptCache.values()].filter((e) =>
    cacheKey(e.ticket).startsWith(host + "__"),
  );
}
