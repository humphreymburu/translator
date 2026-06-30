import type { Segment, TermPair, QaFinding } from "@/lib/types";

// Deterministic: no LLM, no false mercy. For every locked term that appears in
// the source segment, the mandated target form must appear in the translation.
export function checkTerminology(segments: Segment[], terms: TermPair[]): QaFinding[] {
  const findings: QaFinding[] = [];
  const locked = terms.filter((t) => t.source && t.target);
  for (const seg of segments) {
    if (!seg.translation) continue;
    const srcLower = seg.sourceText.toLowerCase();
    const tgtLower = seg.translation.toLowerCase();
    for (const term of locked) {
      if (!srcLower.includes(term.source.toLowerCase())) continue;
      const expected = (term.keepUntranslated ? term.source : term.target).toLowerCase();
      if (!tgtLower.includes(expected)) {
        findings.push({
          type: "terminology",
          segmentIdx: seg.idx,
          message: `"${term.source}" should render as "${term.keepUntranslated ? term.source : term.target}"`,
        });
      }
    }
  }
  return findings;
}
