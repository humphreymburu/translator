import type { Ticket } from "@/lib/types";

export function translateWithMasterPrompt(
  masterPrompt: string,
  t: Ticket,
  segment: string,
  idx: number,
  total: number,
  rollingContext: string,
): string {
  return [
    "MASTER PROMPT TO FOLLOW EXACTLY:",
    masterPrompt.trim(),
    "",
    translateUserPrompt(t, segment, idx, total, rollingContext),
  ].join("\n");
}

// Per-segment translation. Restates locale + the three dimensions because
// consistency (especially inclusive language) drifts across chunk borders.
// A short rolling context of prior segments keeps anaphora and terms coherent.
export function translateUserPrompt(
  t: Ticket,
  segment: string,
  idx: number,
  total: number,
  rollingContext: string,
): string {
  const localeNote = t.locale.trim() ? ` (${t.locale})` : "";
  return [
    `Translate the segment below from ${t.srcLang} to ${t.tgtLang}${localeNote} following your system instructions exactly — especially GENDER-INCLUSIVE LANGUAGE (every sentence), DIPLOMATIC REGISTER (match formality, never inflate, no added connectives) and EMOTIONAL FIDELITY (first-person voice, devices recreated natively).`,
    "Output ONLY the translation. Then a line containing exactly ===NOTES=== followed by terse bullet notes of any non-literal / transcreated choices (or 'none').",
    rollingContext ? `\nPrevious translated context (for consistency, do not re-translate):\n${rollingContext}` : "",
    "",
    `SEGMENT ${idx + 1} of ${total}:`,
    segment,
  ].join("\n");
}

// Back-translation critic: a cheap comparison task on suspect segments only.
export function backTranslatePrompt(t: Ticket, target: string): string {
  return [
    `Back-translate the following ${t.tgtLang} text into ${t.srcLang} as literally as is natural.`,
    "Output ONLY the back-translation, no commentary.",
    "",
    target,
  ].join("\n");
}

export function driftJudgePrompt(srcLang: string, source: string, backTranslation: string): string {
  return [
    `Compare an original ${srcLang} segment with a back-translation of its translation.`,
    "Report meaning drift only: omissions, additions, or register inflation (formality raised, connectives added).",
    'Respond with ONLY JSON: {"drift": true|false, "issues": ["..."]}',
    "",
    `ORIGINAL:\n${source}`,
    "",
    `BACK-TRANSLATION:\n${backTranslation}`,
  ].join("\n");
}
