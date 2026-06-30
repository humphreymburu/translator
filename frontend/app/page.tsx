"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

const TARGETS: [string, string][] = [
  ["Spanish", "es-419 (Latin American Spanish)"],
  ["French", "fr-FR"],
  ["Arabic", "ar (Modern Standard)"],
  ["Swahili", "sw-KE"],
  ["Chinese", "zh-Hans (Simplified)"],
  ["Portuguese", "pt-BR"],
];

export default function TicketPage() {
  const router = useRouter();
  const [domain, setDomain] = useState("NGOs / environment & climate");
  const [orgUrl, setOrgUrl] = useState("https://www.unep.org");
  const [srcLang, setSrcLang] = useState("English");
  const [tgtLang, setTgtLang] = useState("Spanish");
  const [locale, setLocale] = useState("es-419 (Latin American Spanish)");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function start() {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/runs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ domain, orgUrl, srcLang, tgtLang, locale }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not start the run.");
      router.push(`/runs/${data.runId}`);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <main className="wrap">
      <div style={{ maxWidth: 720 }}>
        <div className="eyebrow">New job ticket</div>
        <h1 style={{ fontSize: 40, lineHeight: 1.08, margin: "10px 0 14px", maxWidth: 560 }}>
          Translate in the organization&rsquo;s <span style={{ color: "var(--proof)" }}>own</span> voice,
          not the machine&rsquo;s.
        </h1>
        <p className="soft" style={{ fontSize: 16, maxWidth: 580, marginBottom: 28 }}>
          Point the bench at an organization&rsquo;s website. It mines their published
          translations, distils a master prompt from how their real translators write,
          and applies it &mdash; locked terminology, mandatory inclusive language, and
          the register of the source preserved.
        </p>

        <div className="card" style={{ padding: 22 }}>
          <div className="field">
            <span className="label">Domain</span>
            <input className="in" value={domain} onChange={(e) => setDomain(e.target.value)} placeholder="e.g. NGOs / environment & climate" />
          </div>
          <div className="field">
            <span className="label">Organization website</span>
            <input className="in" value={orgUrl} onChange={(e) => setOrgUrl(e.target.value)} placeholder="https://www.example.org" />
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
            <div className="field">
              <span className="label">Source language</span>
              <input className="in" value={srcLang} onChange={(e) => setSrcLang(e.target.value)} />
            </div>
            <div className="field">
              <span className="label">Target language</span>
              <input className="in" value={tgtLang} onChange={(e) => setTgtLang(e.target.value)} />
            </div>
          </div>
          <div className="field">
            <span className="label">Locale / variety</span>
            <input className="in" value={locale} onChange={(e) => setLocale(e.target.value)} placeholder="es-419, fr-CA, pt-BR…" />
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 7, marginBottom: 20 }}>
            {TARGETS.map(([l, loc]) => (
              <button
                key={l}
                className={"chip" + (tgtLang === l ? " on" : "")}
                onClick={() => { setTgtLang(l); setLocale(loc); }}
              >
                {l}
              </button>
            ))}
          </div>
          <button className="btn proof" onClick={start} disabled={busy} style={{ width: "100%" }}>
            {busy ? "Starting…" : "Mine site & build master prompt"}
          </button>
          {error && <p style={{ color: "var(--proof)", fontSize: 13, marginTop: 12 }}>{error}</p>}
        </div>

        <p className="faint" style={{ fontSize: 12.5, marginTop: 16, lineHeight: 1.6 }}>
          Mining is a once-per-organization cost. After the first run the master prompt is
          cached, so future translations for the same site and language pair start instantly.
        </p>
      </div>
    </main>
  );
}
