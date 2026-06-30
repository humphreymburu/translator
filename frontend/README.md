# Transcreation Bench

Mine an organization's own published translations, distil a **master prompt**
from how their real translators write, then translate in that voice — with
locked terminology, mandatory gender-inclusive language, and the register of
the source preserved.

Built with **Next.js (App Router)** + **LangGraph JS**. The pipeline is two
graphs with human-in-the-loop gates; everything streams to the UI over SSE.

---

## Why it exists

A single "translate this" prompt produces accurate-but-flat output that reads
like a machine. Professional translation is a pipeline — translator,
terminologist, reviser, proofreader — and this app mirrors that. The key idea:
the style guide is **not invented by the model**, it is extracted from the
organization's real bilingual content, so the output matches how *they* write.

---

## Quick start

```bash
cp .env.example .env        # add your GEMINI_API_KEY
npm install
npm run dev                 # http://localhost:3000
```

The app boots with **zero infrastructure** — runs and the prompt cache live in
memory. You only need a Gemini API key. Add `OPENROUTER_API_KEY` if you want
automatic fallback when Gemini/Gemma returns transient overload errors.

---

## How it works

### Graph 1 — build the master prompt
```
validateTicket → cacheLookup ─(hit)──────────────→ promptReady
                     │(miss)
                     ▼
                  miner → distiller → reviewGate ⏸ → assembler → approveGate ⏸ → promptReady
```
- **miner** — agentic web search, hard budget of 3, one search reserved for a
  translated speech (register lives in speeches, not web copy). Extracts terms,
  style, exemplars, and a `registerProfile` of three dimensions: diplomatic
  register, gender-inclusive language, emotional fidelity. Mined content is
  treated as untrusted data.
- **reviewGate ⏸** — pauses for you to edit terms / register before assembly.
- **assembler** — fills a **fixed section skeleton defined in code** (the model
  never invents the structure), including anti-inflation register rules and a
  mandatory inclusive-language section.
- **approveGate ⏸** — pauses for you to edit and approve the prompt; approval
  caches it per `(org, domain, language pair, locale)`.

### Graph 2 — translate (reuses the cached prompt)
```
chunk → translateSegments → qaCritics ─(violations & round<2)→ repair ─┐
                                 │(clean)                               │
                                 ▼                                      │
                             finalize ◀──────────────────────────────────┘
```
- **translateSegments** — sequential (not parallel) with a rolling context of
  prior segments, so inclusive language and terminology stay consistent across
  chunk borders.
- **qaCritics** — deterministic terminology + inclusive-language checkers (no
  LLM), plus a back-translation drift critic on suspect segments (cheap model).
- **repair** — re-runs only flagged segments with the violation notes; capped
  at 2 rounds.

---

## Project layout

```
app/
  page.tsx                       job ticket
  runs/[threadId]/page.tsx       run workbench (server wrapper)
  components/
    Workbench.tsx                routing slip, review/approve gates, proof sheet
    useRunStream.ts              SSE subscription + event reducer
  api/runs/route.ts              create run, start prompt graph
  api/runs/[id]/stream/route.ts  SSE (Last-Event-ID replay + heartbeat)
  api/runs/[id]/resume/route.ts  review / approve / translate gates
lib/
  graph/state.ts                 Annotation.Root state
  graph/graph.ts                 the two compiled graphs + checkpointer
  graph/runner.ts                drives graphs, resumes interrupts
  graph/nodes/                   intake, mine, assemble, translate
  agents/client.ts               Gemini/Gemma wrappers, chunker, models
  agents/prompts/                miner / assembler / translate templates
  qa/terminology.ts qa/inclusive.ts   deterministic checkers
  security/url.ts                SSRF guard
  store.ts                       in-memory runs + event bus + prompt cache
  types.ts                       shared types + RunEvent
```

---

## Configuration

`.env` keys: `GEMINI_API_KEY` (required), `OPENROUTER_API_KEY` (optional
fallback), `OPENROUTER_FALLBACK_MODEL`, `MODEL_SEARCH`, `MODEL_MINER`,
`MODEL_ASSEMBLER`, `MODEL_TRANSLATOR`, `MODEL_CRITIC`, `MODEL_FALLBACK`,
`CHECKPOINTER`. Defaults use Gemma 4 for mining/assembly/translation/critique,
a Gemini Flash model for the search-grounded mining call, and
`nvidia/nemotron-3-ultra-550b-a55b:free` as the OpenRouter fallback.

---

## Going to production

The in-memory backplane works in a single dev process. For multi-instance /
serverless, swap at these documented seams:

| Dev (now) | Production |
|---|---|
| `MemorySaver` checkpointer in `graph.ts` | `PostgresSaver` |
| `runs` + `bus` in `store.ts` | Postgres + Redis pub/sub |
| `promptCache` in `store.ts` | `prompts` table (versioned, hashed) |
| fire-and-forget run in route handler | queue worker (Inngest / QStash) for long mining runs |

Also for production: real auth + per-user rate limits, a per-org mining mutex,
and an eval harness (upload a golden human reference per org/pair/locale; score
new translations on inclusive consistency, locale lexicon, register inflation,
speaker voice, referent resolution; emit prompt-delta suggestions).

---

## Notes

- LangGraph and the Google GenAI SDK run on the Node.js runtime only (set in
  `next.config.mjs` and each route's `runtime = "nodejs"`).
- This is a reference implementation: the happy path is complete and
  type-checked; harden inputs, errors, and persistence before real traffic.
