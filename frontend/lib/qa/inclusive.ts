import type { Segment, QaFinding, RegisterProfile } from "@/lib/types";

// A lint rule flags a forbidden generic form unless an inclusive alternative is
// present nearby. Rules are seeded from the mined inclusive profile; the Spanish
// defaults below encode the es-419 conventions learned from the UNEP comparison.
export interface InclusiveRule {
  // word/phrase that is a red flag if it appears bare
  flag: RegExp;
  // at least one of these nearby signals the inclusive form was used instead
  satisfiedBy?: RegExp;
  message: string;
}

export function buildInclusiveRules(profile: RegisterProfile, tgtLang: string): InclusiveRule[] {
  const rules: InclusiveRule[] = [];
  const lang = tgtLang.toLowerCase();
  if (lang.startsWith("spanish") || lang.startsWith("es")) {
    rules.push(
      { flag: /\bamigos\b/i, satisfiedBy: /\bamistades\b/i, message: 'prefer "amistades" over generic "amigos"' },
      { flag: /\b(a|para) todos\b/i, satisfiedBy: /todas y todos|todos y todas/i, message: 'prefer "todas y todos"' },
      { flag: /\blos activistas\b/i, satisfiedBy: /las y los activistas|activistas/i, message: 'prefer "las y los activistas"' },
    );
  }
  // Append any explicit inclusive markers the miner surfaced as soft reminders.
  for (const note of profile.inclusive || []) {
    const m = note.match(/"([^"]+)"/);
    if (m) rules.push({ flag: new RegExp("(?!)"), message: `mined convention: ${m[1]}` });
  }
  return rules;
}

export function checkInclusive(segments: Segment[], rules: InclusiveRule[]): QaFinding[] {
  const findings: QaFinding[] = [];
  for (const seg of segments) {
    if (!seg.translation) continue;
    for (const rule of rules) {
      if (rule.flag.source === "(?!)") continue; // reminder-only rule
      if (rule.flag.test(seg.translation)) {
        if (rule.satisfiedBy && rule.satisfiedBy.test(seg.translation)) continue;
        findings.push({ type: "inclusive", segmentIdx: seg.idx, message: rule.message });
      }
    }
  }
  return findings;
}
