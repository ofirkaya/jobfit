// ─────────────────────────────────────────────────────────────
// The research brief: checking it and turning it into text.
//
// verifyBrief() is the safety check done by CODE, not by Claude:
//   - a fact is kept ONLY if it points to a real source the agent saw
//   - a section with no facts left says "No public information found"
//   - "high" confidence needs at least 2 different sources
//   - every section exists, in a fixed order
// ─────────────────────────────────────────────────────────────

import { SECTIONS } from "./prompts.js";

const CONFIDENCE = ["high", "medium", "low", "none"];
const str = (v) => (v == null ? "" : String(v)).trim();

/**
 * @param {object} raw      the brief Claude returned
 * @param {Array}  sources  the real sources: [{ id, title, url }]
 */
export function verifyBrief(raw, sources) {
  const byId = new Map(sources.map((s) => [s.id, s]));
  const rawSections = Array.isArray(raw?.sections) ? raw.sections : [];
  let removedFacts = 0;

  const sections = SECTIONS.map(({ key, title }) => {
    const found = rawSections.find((s) => s?.key === key) || {};
    const facts = (Array.isArray(found.facts) ? found.facts : [])
      .map((f) => ({
        text: str(f?.text),
        // keep only source numbers that really exist, without duplicates
        sourceIds: [...new Set((Array.isArray(f?.sourceIds) ? f.sourceIds : []).map(Number))].filter((id) => byId.has(id)),
      }))
      .filter((f) => {
        const ok = f.text && f.sourceIds.length > 0;
        if (!ok && f.text) removedFacts++;
        return ok;
      });

    let confidence = CONFIDENCE.includes(found.confidence) ? found.confidence : "low";
    const distinctSources = new Set(facts.flatMap((f) => f.sourceIds)).size;
    if (!facts.length) confidence = "none";
    else if (confidence === "none") confidence = "low";
    else if (confidence === "high" && distinctSources < 2) confidence = "medium";

    const notFound = facts.length
      ? ""
      : str(found.notFound) || `No public information found about ${title.toLowerCase()}.`;

    return { key, title, confidence, facts, notFound };
  });

  const id = raw?.identity || {};
  const identity = {
    status: ["clear", "ambiguous", "not_found"].includes(id.status) ? id.status : "clear",
    officialName: str(id.officialName),
    website: str(id.website),
    note: str(id.note),
    candidates: (Array.isArray(id.candidates) ? id.candidates : [])
      .map((c) => ({ name: str(c?.name), description: str(c?.description), url: str(c?.url) }))
      .filter((c) => c.name),
    question: str(id.question),
  };

  // Only keep the sources that are actually used, so the list stays short.
  const usedIds = new Set(sections.flatMap((s) => s.facts.flatMap((f) => f.sourceIds)));
  const usedSources = sources.filter((s) => usedIds.has(s.id));

  return { identity, sections, sources: usedSources, removedFacts };
}

/**
 * The brief as plain text, for the editable box in the app.
 * This text (after your edits) is what the tailoring step receives.
 */
export function briefToText(brief, { company, role } = {}) {
  const lines = [`RESEARCH BRIEF: ${brief.identity.officialName || company || "company"}${role ? ` (${role})` : ""}`];
  if (brief.identity.website) lines.push(`Website: ${brief.identity.website}`);
  if (brief.identity.status === "ambiguous") {
    lines.push("", "WARNING: the company could not be clearly identified.", brief.identity.question);
  }

  for (const s of brief.sections) {
    lines.push("", `${s.title.toUpperCase()} [confidence: ${s.confidence}]`);
    if (s.facts.length) s.facts.forEach((f) => lines.push(`- ${f.text} [${f.sourceIds.join(", ")}]`));
    else lines.push(`- ${s.notFound}`);
  }

  if (brief.sources.length) {
    lines.push("", "SOURCES");
    brief.sources.forEach((s) => lines.push(`[${s.id}] ${s.title} — ${s.url}`));
  }
  return lines.join("\n");
}
