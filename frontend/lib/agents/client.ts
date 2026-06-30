import { GoogleGenAI, ThinkingLevel, type GenerateContentConfig } from "@google/genai";

let _client: GoogleGenAI | null = null;
function client(): GoogleGenAI {
  if (!_client) {
    const apiKey = process.env.GEMINI_API_KEY ?? process.env.GOOGLE_API_KEY;
    if (!apiKey) throw new Error("GEMINI_API_KEY is not set.");
    _client = new GoogleGenAI({ apiKey });
  }
  return _client;
}

export const MODELS = {
  miner: process.env.MODEL_MINER || "gemma-4-31b-it",
  search: process.env.MODEL_SEARCH || process.env.MODEL_MINER_SEARCH || "gemini-2.5-flash",
  assembler: process.env.MODEL_ASSEMBLER || "gemma-4-31b-it",
  translator: process.env.MODEL_TRANSLATOR || "gemma-4-31b-it",
  critic: process.env.MODEL_CRITIC || "gemma-4-26b-a4b-it",
  fallback: process.env.MODEL_FALLBACK || process.env.OPENROUTER_FALLBACK_MODEL || "nvidia/nemotron-3-ultra-550b-a55b:free",
};

function generationConfig(opts: {
  maxTokens?: number;
  system?: string;
  search?: boolean;
  thinking?: boolean;
  responseMimeType?: string;
}): GenerateContentConfig {
  return {
    maxOutputTokens: opts.maxTokens,
    systemInstruction: opts.system,
    responseMimeType: opts.responseMimeType,
    thinkingConfig: opts.thinking ? { thinkingLevel: ThinkingLevel.HIGH } : undefined,
    tools: opts.search ? [{ googleSearch: {} }] : undefined,
  };
}

type GenerateResponseLike = {
  candidates?: Array<{
    finishReason?: string;
    finishMessage?: string;
    content?: { parts?: Array<{ text?: string; [key: string]: unknown }> };
    groundingMetadata?: { webSearchQueries?: string[] };
  }>;
  promptFeedback?: {
    blockReason?: string;
    blockReasonMessage?: string;
    safetyRatings?: unknown[];
  };
};

function asGenerateResponseLike(res: unknown): GenerateResponseLike {
  return res as GenerateResponseLike;
}

function collectSearchQueries(res: unknown): string[] {
  const candidates = asGenerateResponseLike(res).candidates ?? [];
  return candidates.flatMap((candidate) => candidate.groundingMetadata?.webSearchQueries ?? []);
}

function responseDiagnostics(res: unknown): string {
  const data = asGenerateResponseLike(res);
  return JSON.stringify({
    promptFeedback: data.promptFeedback,
    candidates: (data.candidates ?? []).map((candidate) => ({
      finishReason: candidate.finishReason,
      finishMessage: candidate.finishMessage,
      partTypes: candidate.content?.parts?.map((part) => Object.keys(part)),
      textPreview: candidate.content?.parts
        ?.map((part) => part.text)
        .filter(Boolean)
        .join("\n")
        .slice(0, 240),
      webSearchQueries: candidate.groundingMetadata?.webSearchQueries,
    })),
  });
}

function outputText(res: unknown): string {
  const candidates = asGenerateResponseLike(res).candidates ?? [];
  return candidates
    .flatMap((candidate) => candidate.content?.parts ?? [])
    .filter((part) => !part.thought && typeof part.text === "string")
    .map((part) => part.text)
    .join("\n");
}

function finishReasons(res: unknown): string[] {
  return (asGenerateResponseLike(res).candidates ?? [])
    .map((candidate) => candidate.finishReason)
    .filter((reason): reason is string => Boolean(reason));
}

function emptyResponseError(kind: string, model: string, res: unknown): Error {
  const diagnostics = responseDiagnostics(res);
  const reasons = finishReasons(res);
  if (reasons.includes("MAX_TOKENS")) {
    return new Error(
      `${kind} model ${model} reached MAX_TOKENS before producing final answer text. ` +
      `Try a larger maxTokens value, a smaller input chunk, or disable thinking. Diagnostics: ${diagnostics}`,
    );
  }
  return new Error(`${kind} model ${model} returned an empty response: ${diagnostics}`);
}

function isTransientModelError(error: unknown): boolean {
  const status = typeof error === "object" && error !== null && "status" in error
    ? String((error as { status?: unknown }).status)
    : "";
  const message = error instanceof Error ? error.message : String(error);
  return (
    status === "429" ||
    status === "500" ||
    status === "502" ||
    status === "503" ||
    status === "504" ||
    /\b(429|500|502|503|504)\b/.test(message) ||
    /\b(UNAVAILABLE|RESOURCE_EXHAUSTED|DEADLINE_EXCEEDED|rate limit|overloaded|high demand|try again later)\b/i.test(message)
  );
}

type OpenRouterResponse = {
  choices?: Array<{
    message?: {
      content?: string | Array<{ type?: string; text?: string; [key: string]: unknown }>;
    };
  }>;
  error?: {
    code?: number | string;
    message?: string;
    status?: string;
  };
};

function openRouterText(data: OpenRouterResponse): string {
  const content = data.choices?.[0]?.message?.content;
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => typeof part.text === "string" ? part.text : "")
      .join("\n");
  }
  return "";
}

async function callOpenRouterText(opts: {
  model: string;
  system?: string;
  user: string;
  maxTokens?: number;
  responseMimeType?: string;
}): Promise<string> {
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) {
    throw new Error("OPENROUTER_API_KEY is not set, so the fallback model cannot be used.");
  }

  const headers: Record<string, string> = {
    Authorization: `Bearer ${apiKey}`,
    "Content-Type": "application/json",
    "HTTP-Referer": process.env.OPENROUTER_SITE_URL || "http://localhost:3000",
    "X-Title": process.env.OPENROUTER_APP_TITLE || "Translator",
  };
  const messages = [
    ...(opts.system ? [{ role: "system", content: opts.system }] : []),
    { role: "user", content: opts.user },
  ];
  const body = {
    model: opts.model,
    messages,
    max_tokens: opts.maxTokens ?? 1500,
    temperature: 0.2,
    ...(opts.responseMimeType === "application/json"
      ? { response_format: { type: "json_object" } }
      : {}),
  };

  const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({})) as OpenRouterResponse;
  if (!res.ok || data.error) {
    const detail = data.error?.message || res.statusText || JSON.stringify(data);
    throw new Error(`OpenRouter model ${opts.model} failed (${res.status}): ${detail}`);
  }

  const text = openRouterText(data).trim();
  if (!text) {
    throw new Error(`OpenRouter model ${opts.model} returned an empty response.`);
  }
  return text;
}

export async function callText(opts: {
  model: string;
  system?: string;
  user: string;
  maxTokens?: number;
  responseMimeType?: string;
  thinking?: boolean;
}): Promise<string> {
  try {
    const res = await client().models.generateContent({
      model: opts.model,
      contents: opts.user,
      config: generationConfig({
        maxTokens: opts.maxTokens ?? 1500,
        system: opts.system,
        responseMimeType: opts.responseMimeType,
        thinking: opts.thinking ?? false,
      }),
    });
    const text = (res.text ?? outputText(res)).trim();
    if (!text.trim()) {
      console.warn(`[model ${opts.model}] empty text response`, responseDiagnostics(res));
      throw emptyResponseError("Model", opts.model, res);
    }
    return text;
  } catch (error) {
    if (!isTransientModelError(error)) throw error;
    const fallback = MODELS.fallback;
    console.warn(`[model ${opts.model}] transient failure; retrying with OpenRouter ${fallback}`, error);
    return callOpenRouterText({
      model: fallback,
      system: opts.system,
      user: opts.user,
      maxTokens: opts.maxTokens,
      responseMimeType: opts.responseMimeType,
    });
  }
}

// Search-enabled call. onSearch is invoked for Google grounding queries when
// the Gemini API returns them, so the graph can stream search log lines to the UI.
export async function callWithSearch(opts: {
  model: string;
  user: string;
  maxTokens?: number;
  maxSearches?: number;
  onSearch?: (query: string) => void;
}): Promise<string> {
  const res = await client().models.generateContent({
    model: opts.model,
    contents: opts.user,
    config: generationConfig({
      maxTokens: opts.maxTokens ?? 2000,
      search: true,
      thinking: false,
    }),
  });
  const text = res.text ?? "";
  if (opts.onSearch) {
    for (const query of collectSearchQueries(res).slice(0, opts.maxSearches ?? 3)) {
      opts.onSearch(query);
    }
  }
  if (!text.trim()) {
    console.warn(`[model ${opts.model}] empty search response`, responseDiagnostics(res));
    throw emptyResponseError("Search model", opts.model, res);
  }
  return text;
}

export function extractJSON<T = unknown>(text: string): T {
  const clean = text.replace(/```json|```/g, "").trim();
  const start = clean.indexOf("{");
  const end = clean.lastIndexOf("}");
  if (start === -1 || end === -1) throw new Error("No JSON object found in agent output");
  return JSON.parse(clean.slice(start, end + 1)) as T;
}

// Paragraph-boundary chunking with sentence-level fallback for oversized paras.
export function chunkText(text: string, max = 1100): string[] {
  const paras = text.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  const units: string[] = [];
  for (const p of paras) {
    if (p.length <= max) { units.push(p); continue; }
    let rest = p;
    while (rest.length > max) {
      let cut = rest.lastIndexOf(". ", max);
      if (cut < max * 0.4) cut = max;
      units.push(rest.slice(0, cut + 1).trim());
      rest = rest.slice(cut + 1).trim();
    }
    if (rest) units.push(rest);
  }
  const chunks: string[] = [];
  let cur = "";
  for (const u of units) {
    if (cur && cur.length + u.length + 2 > max) { chunks.push(cur); cur = u; }
    else cur = cur ? cur + "\n\n" + u : u;
  }
  if (cur) chunks.push(cur);
  return chunks;
}

export function sha1(input: string): string {
  // Lightweight, dependency-free hash for cache keys (not for security).
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}
