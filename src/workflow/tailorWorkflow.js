// ─────────────────────────────────────────────────────────────
// The FIXED WORKFLOW. Not an agent: the steps are always the same,
// in the same order, and the code (not Claude) decides what happens next.
//
//   startJob():  tailor → review
//   fixJob():    tailor again with the reviewer's problems → review   (max N rounds)
//   recheck():   review only (after you edited the CV yourself)
// ─────────────────────────────────────────────────────────────

import { config } from "../config.js";
import { askClaudeForJson, FriendlyError } from "../lib/claude.js";
import {
  TAILOR_SYSTEM,
  TAILOR_SCHEMA,
  tailorPrompt,
  reviewSystem,
  reviewPrompt,
  REVIEW_SCHEMA,
} from "./prompts.js";
import { normalizeCvDoc, cvDocToText } from "../shared/cvDocument.js";

// Check the inputs before spending any money on API calls.
export function validateJob(job) {
  const cv = String(job?.cv || "").trim();
  const jd = String(job?.jd || "").trim();
  if (cv.length < 100) throw new FriendlyError("Paste your CV first. It looks too short.", 400);
  if (jd.length < 100) throw new FriendlyError("Paste the full job description first.", 400);
  if (cv.length > config.maxCvChars) {
    throw new FriendlyError(`Your CV is very long (${cv.length} characters). The limit is ${config.maxCvChars}. Please shorten it.`, 400);
  }
  if (jd.length > config.maxJobChars) {
    throw new FriendlyError(`The job description is very long (${jd.length} characters). The limit is ${config.maxJobChars}. Please paste only the relevant part.`, 400);
  }
  return {
    cv,
    jd,
    company: String(job.company || "").trim(),
    role: String(job.role || "").trim(),
  };
}

// Step: tailor. Returns the CV in parts (cvDoc, for the design template)
// and as plain text (cv, for the reviewer, Copy and .txt).
async function tailor(job, reviewerProblems = [], previousCvText = "") {
  const { data, usage } = await askClaudeForJson({
    label: reviewerProblems.length ? "fix" : "tailor",
    system: TAILOR_SYSTEM,
    prompt: tailorPrompt(job, reviewerProblems, previousCvText),
    schema: TAILOR_SCHEMA,
  });
  const cvDoc = normalizeCvDoc(data.cvDoc);
  const cv = cvDocToText(cvDoc);
  if (cv.length < 50) throw new FriendlyError("Claude returned an empty CV. Please try again.", 502);
  return { tailored: { cvDoc, cv, changes: data.changes || [], keywords: data.keywords || [] }, usage };
}

// The CV the browser sends back: the parts (cvDoc) if it has them, otherwise plain text.
function tailoredText({ cvDoc, tailoredCv }) {
  return cvDoc ? cvDocToText(cvDoc) : String(tailoredCv || "").trim();
}

// Severity order: critical first, then major, then minor.
const SEVERITY_RANK = { critical: 0, major: 1, minor: 2 };

// Clean up the reviewer's problem list:
// - every invented fact (fabrication) is ALWAYS critical, whatever Claude said
// - unknown severities become "major"
// - sorted so the most serious problems come first
export function normalizeProblems(list) {
  return (Array.isArray(list) ? list : [])
    .filter((p) => p && p.text)
    .map((p) => {
      const type = ["fabrication", "match", "clarity"].includes(p.type) ? p.type : "clarity";
      let severity = p.severity in SEVERITY_RANK ? p.severity : "major";
      if (type === "fabrication") severity = "critical";
      return { type, severity, text: String(p.text) };
    })
    .sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]);
}

// Step: review. The APPROVAL RULE is decided here in code, not by Claude alone.
async function review(job, tailoredCv) {
  const { data, usage } = await askClaudeForJson({
    label: "review",
    system: reviewSystem(config.approvalScore),
    prompt: reviewPrompt(job, tailoredCv),
    schema: REVIEW_SCHEMA,
  });
  const score = Math.max(0, Math.min(100, Math.round(Number(data.score) || 0)));
  const problems = normalizeProblems(data.problems);
  const hasFabrication = problems.some((p) => p.type === "fabrication");
  const approved = data.verdict === "approved" && score >= config.approvalScore && !hasFabrication;
  return {
    review: {
      score,
      approved,
      summary: data.summary || "",
      strengths: data.strengths || [],
      problems,
      gaps: data.gaps || [],
    },
    usage,
  };
}

// Add up the usage of several calls.
function addUsage(...list) {
  return list.reduce(
    (sum, u) => ({
      inputTokens: sum.inputTokens + u.inputTokens,
      outputTokens: sum.outputTokens + u.outputTokens,
      webSearches: sum.webSearches + u.webSearches,
      costUsd: Math.round((sum.costUsd + u.costUsd) * 10000) / 10000,
      calls: sum.calls + 1,
    }),
    { inputTokens: 0, outputTokens: 0, webSearches: 0, costUsd: 0, calls: 0 },
  );
}

// ── The three public actions ────────────────────────────────

export async function startJob(rawJob) {
  const job = validateJob(rawJob);
  const t = await tailor(job, []);
  const r = await review(job, t.tailored.cv);
  return { ...t.tailored, review: r.review, fixRound: 0, usage: addUsage(t.usage, r.usage) };
}

export async function fixJob(rawJob, { problems, fixRound, cvDoc, tailoredCv }) {
  const job = validateJob(rawJob);
  const round = Number(fixRound) || 0;
  if (round >= config.maxFixRounds) {
    throw new FriendlyError(
      `Automatic fixing already ran ${config.maxFixRounds} times. Edit the CV yourself and use "Re-check my edits".`,
      400,
    );
  }
  const cleanProblems = normalizeProblems(problems);
  if (!cleanProblems.length) throw new FriendlyError("There are no problems to fix.", 400);

  // The previous version is sent along, so Claude fixes it instead of starting over.
  const t = await tailor(job, cleanProblems, tailoredText({ cvDoc, tailoredCv }));
  const r = await review(job, t.tailored.cv);
  return { ...t.tailored, review: r.review, fixRound: round + 1, usage: addUsage(t.usage, r.usage) };
}

export async function recheck(rawJob, { cvDoc, tailoredCv }) {
  const job = validateJob(rawJob);
  const text = tailoredText({ cvDoc, tailoredCv });
  if (text.length < 100) throw new FriendlyError("The CV is too short to review.", 400);
  const r = await review(job, text);
  return { review: r.review, usage: addUsage(r.usage) };
}
