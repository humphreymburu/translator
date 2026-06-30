"use client";

import { useEffect, useState } from "react";
import { useRunStream } from "@/app/components/useRunStream";
import type { TermPair } from "@/lib/types";

const STAGES = [
  { id: "validate", n: "01", name: "Ticket validation" },
  { id: "cache", n: "02", name: "Prompt cache lookup" },
  { id: "discover", n: "03", name: "Site discovery & corpus mining" },
  { id: "review", n: "04", name: "Mined asset review" },
  { id: "assemble", n: "05", name: "Master prompt assembly" },
  { id: "approve", n: "06", name: "Master prompt approval" },
  { id: "translate", n: "07", name: "Translation & QA" },
];

async function resume(runId: string, body: Record<string, unknown>) {
  const res = await fetch(`/api/runs/${runId}/resume`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(typeof data.error === "string" ? data.error : `Resume failed with ${res.status}`);
  }
}

export default function Workbench({ runId }: { runId: string }) {
  const s = useRunStream(runId);
  const streamBadge =
    s.streamStatus === "open" ? "badge done" :
    s.streamStatus === "reconnecting" ? "badge run" :
    s.streamStatus === "closed" ? "badge" :
    "badge run";
  const streamLabel =
    s.streamStatus === "open" ? "STREAM OPEN" :
    s.streamStatus === "reconnecting" ? "RECONNECTING" :
    s.streamStatus === "closed" ? "STREAM CLOSED" :
    "CONNECTING";

  // local editable copies for the review gate
  const [terms, setTerms] = useState<TermPair[] | null>(null);
  const [promptDraft, setPromptDraft] = useState<string | null>(null);
  const [source, setSource] = useState("");
  const [phase, setPhase] = useState<"pipeline" | "translate">("pipeline");
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  useEffect(() => {
    if (s.gate === "review" || s.gate === "approve") {
      setPhase("pipeline");
    }
  }, [s.gate]);

  const runAction = async (name: string, body: Record<string, unknown>) => {
    setActionError(null);
    setBusyAction(name);
    try {
      await resume(runId, body);
    } catch (e) {
      setActionError((e as Error).message);
    } finally {
      setBusyAction(null);
    }
  };

  const mined = s.mined;
  const editableTerms = terms ?? mined?.terms ?? [];
  const draft = promptDraft ?? s.prompt?.text ?? "";
  const promptApproved = Boolean(s.prompt && s.gate !== "approve");
  const isTranslating = s.translationStatus === "running";
  const canTranslate = promptApproved && source.trim().length > 0 && !isTranslating && busyAction === null;
  const actionNeeded =
    s.gate === "review"
      ? "Review mined assets"
      : s.gate === "approve"
        ? "Approve master prompt"
        : null;
  const translatedText = s.segments
    .map((seg) => seg.translation)
    .filter(Boolean)
    .join("\n\n");

  return (
    <main className="wrap">
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", marginBottom: 22, flexWrap: "wrap", gap: 10 }}>
        <div>
          <div className="eyebrow">Run {runId}</div>
          <h1 style={{ fontSize: 26, marginTop: 4 }}>Routing slip</h1>
        </div>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <span className={streamBadge}>{streamLabel}</span>
          {s.prompt && (
            <>
            <button className={"chip" + (phase === "pipeline" ? " on" : "")} onClick={() => setPhase("pipeline")}>Prompt</button>
            <button className={"chip" + (phase === "translate" ? " on" : "")} disabled={!promptApproved} onClick={() => setPhase("translate")}>Translate</button>
            </>
          )}
        </div>
      </div>

      <div className="mono faint" style={{ fontSize: 11.5, marginBottom: 14 }}>
        {s.lastEvent
          ? `Last event: ${s.lastEvent}${s.lastEventAt ? ` at ${new Date(s.lastEventAt).toLocaleTimeString()}` : ""}`
          : "Waiting for the first progress event..."}
      </div>

      {s.error && (
        <div className="card" style={{ padding: 16, marginBottom: 20, borderColor: "var(--proof)", color: "var(--proof)" }}>
          {s.error}
        </div>
      )}

      {actionError && (
        <div className="card" style={{ padding: 16, marginBottom: 20, borderColor: "var(--proof)", color: "var(--proof)" }}>
          {actionError}
        </div>
      )}

      {actionNeeded && (
        <div className="action-callout">
          <span className="badge err">ACTION NEEDED</span>
          <span>{actionNeeded}</span>
        </div>
      )}

      {phase === "pipeline" && (
        <div style={{ display: "grid", gridTemplateColumns: "minmax(280px,1fr) minmax(320px,1.25fr)", gap: 22 }}>
          {/* routing slip */}
          <section className="card" style={{ padding: 20, alignSelf: "start" }}>
            {STAGES.map((st, i) => {
              const status = s.stages[st.id]?.status ?? "idle";
              const needsAction = s.gate === st.id;
              const cls = needsAction ? "badge err" : status === "running" ? "badge run" : status === "done" ? "badge done" : status === "error" ? "badge err" : "badge";
              const label = needsAction ? "ACTION NEEDED" : status === "running" ? "RUNNING" : status === "done" ? "CLEARED" : status === "error" ? "FAILED" : "PENDING";
              return (
                <div key={st.id} style={{ display: "flex", gap: 13, paddingBottom: i < STAGES.length - 1 ? 16 : 0, marginBottom: i < STAGES.length - 1 ? 16 : 0, borderBottom: i < STAGES.length - 1 ? "1px dashed var(--line-soft)" : "none" }}>
                  <div className="mono faint" style={{ fontSize: 12, paddingTop: 2 }}>{st.n}</div>
                  <div style={{ flex: 1 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                      <span style={{ fontWeight: 500, fontSize: 14 }}>{st.name}</span>
                      <span className={cls}>{label}</span>
                    </div>
                    <p className="soft" style={{ margin: "4px 0 0", fontSize: 12.5 }}>
                      {s.stages[st.id]?.note ?? (status === "idle" ? "No event received yet." : "")}
                    </p>
                    {st.id === "discover" && s.searchLog.length > 0 && (
                      <div style={{ marginTop: 8 }}>
                        {s.searchLog.map((l, j) => (
                          <div key={j} className="mono faint" style={{ fontSize: 11.5, paddingLeft: 4 }}>
                            └─ search {l.index}/{l.total}: &ldquo;{l.query}&rdquo;
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </section>

          {/* mined review gate */}
          <section className={"card gate-card" + (s.gate === "review" ? " active" : "")} style={{ padding: 20 }}>
            {!mined && <p className="faint" style={{ fontSize: 13 }}>Mined assets will appear here for your review before the master prompt is built.</p>}
            {mined && (
              <>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 14 }}>
                  <div className="eyebrow">Mined assets</div>
                  <span className={"badge " + (mined.confidence === "high" ? "done" : mined.confidence === "low" ? "err" : "")}>
                    CONFIDENCE {mined.confidence.toUpperCase()}
                  </span>
                </div>

                <div className="mono faint" style={{ fontSize: 11, marginBottom: 8 }}>TERMINOLOGY · editable</div>
                <div style={{ border: "1px solid var(--line-soft)", borderRadius: 8, overflow: "hidden", marginBottom: 16 }}>
                  {editableTerms.map((t, i) => (
                    <div key={i} className="termrow">
                      <span className="src">{t.source}</span>
                      <span className="arr">→</span>
                      <input
                        className="tgt"
                        value={t.target}
                        onChange={(e) => {
                          const next = [...editableTerms];
                          next[i] = { ...t, target: e.target.value, edited: true };
                          setTerms(next);
                        }}
                        style={{ flex: 1, border: "none", background: "transparent", fontFamily: "var(--mono)", fontSize: "12.5px", color: "var(--proof)", outline: "none" }}
                      />
                    </div>
                  ))}
                </div>

                {mined.mechanics && mined.mechanics.length > 0 && (
                  <div className="profile">
                    <div className="h">MECHANICS</div>
                    <p className="soft" style={{ margin: 0, fontSize: 12.5 }}>{mined.mechanics.join(" · ")}</p>
                  </div>
                )}

                {(["diplomatic", "inclusive", "emotional"] as const).map((k) => {
                  const items = mined.registerProfile[k];
                  if (!items || items.length === 0) return null;
                  const head = k === "diplomatic" ? "DIPLOMATIC REGISTER" : k === "inclusive" ? "GENDER-INCLUSIVE (MANDATORY)" : "EMOTIONAL FIDELITY";
                  return (
                    <div className="profile" key={k}>
                      <div className="h">{head}</div>
                      <p className="soft" style={{ margin: 0, fontSize: 12.5 }}>{items.join(" · ")}</p>
                    </div>
                  );
                })}

                {s.gate === "review" && (
                  <button
                    className="btn proof"
                    style={{ width: "100%", marginTop: 14 }}
                    disabled={busyAction !== null}
                    onClick={() => runAction("review", { gate: "review", edits: { terms: editableTerms } })}
                  >
                    {busyAction === "review" ? "Building master prompt..." : "Accept assets & build master prompt"}
                  </button>
                )}
                {mined.raw && <p className="faint" style={{ fontSize: 12, marginTop: 10, whiteSpace: "pre-wrap" }}>{mined.raw.slice(0, 600)}</p>}
              </>
            )}
          </section>
        </div>
      )}

      {/* master prompt approve */}
      {phase === "pipeline" && s.prompt && (
        <section className={"card gate-card" + (s.gate === "approve" ? " active" : "")} style={{ marginTop: 22, overflow: "hidden" }}>
          <div style={{ padding: "13px 20px", borderBottom: "1px solid var(--line)", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
            <div>
              <div className="eyebrow">Master prompt · v{s.prompt.version}</div>
              <div className="mono faint" style={{ fontSize: 11.5, marginTop: 2 }}>hash {s.prompt.hash}</div>
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              {s.gate === "approve" ? (
                <button className="btn proof" disabled={busyAction !== null} onClick={() => runAction("approve", { gate: "approve", promptText: draft })}>Approve &amp; cache</button>
              ) : (
                <button className="btn" disabled={!promptApproved} onClick={() => setPhase("translate")}>Use in translation →</button>
              )}
            </div>
          </div>
          <textarea
            className="in"
            value={draft}
            onChange={(e) => setPromptDraft(e.target.value)}
            style={{ width: "100%", minHeight: 360, border: "none", borderRadius: 0, fontFamily: "var(--mono)", fontSize: 13, lineHeight: 1.7, background: "var(--surface)" }}
          />
          <div className="faint" style={{ padding: "10px 20px", borderTop: "1px solid var(--line-soft)", fontSize: 12 }}>
            Edit anything here &mdash; this text is the contract the translator obeys. Approving bumps the version and caches it for this organization and language pair.
          </div>
        </section>
      )}

      {/* translation result page */}
      {phase === "translate" && (
        <div className="result-grid">
          <section className="card result-card">
            <div className="result-head">Source</div>
            <div className="result-body source input">
              <textarea className="in result-input" value={source} onChange={(e) => setSource(e.target.value)} placeholder="Paste the source text — e.g. the speech — and translate it with the master prompt." />
              <button className="btn proof" style={{ marginTop: 12 }} disabled={!canTranslate} onClick={() => { setSource(source); void runAction("translate", { gate: "translate", sourceText: source }); }}>
                {isTranslating || busyAction === "translate" ? "Translating..." : "Translate with master prompt"}
              </button>
              {!promptApproved && <p className="faint" style={{ fontSize: 12, margin: "10px 0 0" }}>Approve and cache the master prompt before translating.</p>}
            </div>
          </section>

          <section className="card result-card result-primary">
            <div className="result-head target">Result</div>
            <div className="result-body target">
              {translatedText ? (
                s.segments.map((seg) => (
                  <p className={seg.status} key={seg.idx}>
                    {seg.translation ?? (
                      <span className="faint">
                        {seg.status === "running" ? "Translating..." : seg.status === "error" ? "Translation failed" : "Queued"}
                      </span>
                    )}
                  </p>
                ))
              ) : (
                <p className="faint">{isTranslating ? "Translation is starting..." : "No translated text yet."}</p>
              )}
            </div>
          </section>
        </div>
      )}
    </main>
  );
}
