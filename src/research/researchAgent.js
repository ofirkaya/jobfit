// ─────────────────────────────────────────────────────────────
// The RESEARCH AGENT. Open-ended: Claude decides by itself what to
// search next, because the path is not known in advance.
// Unlike the fixed tailoring workflow, the number of steps varies,
// so it ALWAYS runs inside hard limits (src/config.js → research):
//   - max web searches and page reads (enforced by the API: max_uses)
//   - a time limit for the whole run (we abort the request)
//   - a cap on how often we continue a paused run
//
// Phase 1: Claude + web_search + web_fetch → research notes
// Phase 2: notes → structured brief (no tools), then the CODE checks every source.
// ─────────────────────────────────────────────────────────────

import { config } from "../config.js";
import { callClaude, askClaudeForJson, responseText, addUsage, FriendlyError } from "../lib/claude.js";
import { agentSystem, agentPrompt, BRIEF_SYSTEM, briefPrompt, BRIEF_SCHEMA } from "./prompts.js";
import { verifyBrief, briefToText } from "./brief.js";

const FETCH_ERRORS = {
  url_not_accessible: "The page could not be opened. It may need a login (for example LinkedIn) or block automated readers.",
  url_not_allowed: "This site does not allow automated reading.",
  unsupported_content_type: "This kind of file cannot be read.",
  content_too_large: "The page is too large to read.",
  too_many_requests: "The site is busy right now. Try again later.",
  max_uses_exceeded: "The page-reading limit was reached before the link was read.",
};

// Compare URLs loosely: ignore "https://", "www.", a trailing "/" and upper/lower case.
export function sameUrl(a, b) {
  const norm = (u) => String(u || "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/+$/, "");
  return norm(a) !== "" && norm(a) === norm(b);
}

function checkInput({ company, jobUrl }) {
  if (!String(company || "").trim()) throw new FriendlyError("Enter the company name first, then research.", 400);
  if (jobUrl) {
    let u;
    try { u = new URL(jobUrl); } catch { throw new FriendlyError("The job link does not look like a web address. It should start with https://", 400); }
    if (!/^https?:$/.test(u.protocol)) throw new FriendlyError("The job link must start with http:// or https://", 400);
    if (jobUrl.length > 250) throw new FriendlyError("The job link is too long (over 250 characters). Paste the job description instead.", 400);
  }
}

/**
 * Collect what the agent saw: search results, pages read, errors and its own notes.
 * Exported so it can be tested without calling Claude.
 */
export function collectFromResponses(responses) {
  const sources = []; // { url, title }
  const queries = [];
  const fetches = []; // { url, ok, errorCode, text, title }
  const toolInputs = new Map(); // server_tool_use id → input
  let notes = "";

  const addSource = (url, title) => {
    if (!url || sources.some((s) => sameUrl(s.url, url))) return;
    sources.push({ url, title: String(title || url).trim() });
  };

  for (const response of responses) {
    for (const block of response.content) {
      if (block.type === "server_tool_use") {
        toolInputs.set(block.id, { name: block.name, input: block.input || {} });
        if (block.name === "web_search" && block.input?.query) queries.push(block.input.query);
      } else if (block.type === "web_search_tool_result") {
        if (Array.isArray(block.content)) block.content.forEach((r) => addSource(r.url, r.title));
      } else if (block.type === "web_fetch_tool_result") {
        const requested = toolInputs.get(block.tool_use_id)?.input?.url;
        const c = block.content || {};
        if (c.type === "web_fetch_result") {
          const doc = c.content || {};
          const text = doc.source?.type === "text" ? String(doc.source.data || "") : "";
          addSource(c.url || requested, doc.title || c.url);
          fetches.push({ url: c.url || requested, requested, ok: true, text, title: doc.title || "" });
        } else {
          fetches.push({ url: requested, requested, ok: false, errorCode: c.error_code || "unavailable" });
        }
      } else if (block.type === "text") {
        // Claude's notes. Add the cited URLs, so the next step can match facts to sources.
        let t = block.text || "";
        const cited = (block.citations || []).map((c) => c.url).filter(Boolean);
        const missing = [...new Set(cited)].filter((u) => !t.includes(u));
        if (missing.length) t += ` (source: ${missing.join(", ")})`;
        notes += t;
        (block.citations || []).forEach((c) => addSource(c.url, c.title));
      }
    }
  }
  return { sources, queries, fetches, notes: notes.trim() };
}

/** Run the research. Returns the verified brief, the job posting result and the cost. */
export async function runResearch(input) {
  checkInput(input);
  const { company, role = "", jobUrl = "", website = "", jd = "" } = input;
  const limits = config.research;

  const tools = [
    // allowed_callers "direct": every search counts against max_uses for the WHOLE run.
    { type: "web_search_20260318", name: "web_search", max_uses: limits.maxSearches, allowed_callers: ["direct"] },
    {
      type: "web_fetch_20260318", name: "web_fetch", max_uses: limits.maxFetches, allowed_callers: ["direct"],
      max_content_tokens: limits.fetchMaxTokens, citations: { enabled: true },
    },
  ];

  // Time limit for the whole research: after timeoutMs we stop the request.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), limits.timeoutMs);
  const started = Date.now();

  const messages = [{ role: "user", content: agentPrompt({ company, role, jobUrl, website, jd }) }];
  const responses = [];
  const usages = [];
  let resumes = 0;
  let stoppedEarly = "";

  try {
    // ── Phase 1: the agent loop ──
    // One request runs many searches on Anthropic's side. If it pauses (pause_turn),
    // we send its work back unchanged and it continues, at most maxResumes times.
    while (true) {
      const { response, usage } = await callClaude(
        { system: agentSystem(limits), messages, tools, output_config: { effort: "medium" } },
        { label: "research", signal: controller.signal },
      );
      responses.push(response);
      usages.push(usage);
      response.content
        .filter((b) => b.type === "server_tool_use")
        .forEach((b) => console.log(`[research] ${b.name}: ${b.input?.query || b.input?.url || ""}`));

      if (response.stop_reason !== "pause_turn") {
        if (response.stop_reason === "max_tokens") stoppedEarly = "The research notes became too long and were cut off.";
        break;
      }
      if (resumes >= limits.maxResumes) { stoppedEarly = "The research was stopped at its step limit."; break; }
      resumes++;
      messages.push({ role: "assistant", content: response.content });
    }
  } catch (err) {
    clearTimeout(timer);
    if (controller.signal.aborted) {
      throw new FriendlyError(`The research took longer than ${Math.round(limits.timeoutMs / 60000)} minutes and was stopped. Try again, or skip research and tailor without it.`, 504);
    }
    throw err;
  }
  clearTimeout(timer);

  const seen = collectFromResponses(responses);

  // ── The job link: did the agent manage to read it? ──
  let jobPosting = { status: "not_given", url: "", message: "", description: "" };
  let jobPage = "";
  if (jobUrl) {
    const attempt = seen.fetches.find((f) => sameUrl(f.requested, jobUrl) || sameUrl(f.url, jobUrl));
    if (attempt?.ok && attempt.text) {
      jobPosting = { status: "read", url: jobUrl, message: "", description: "" };
      // Only copy the description from the page if you have not pasted it already (saves tokens).
      if (!jd.trim()) jobPage = attempt.text;
    } else {
      const why = attempt ? FETCH_ERRORS[attempt.errorCode] || "The page could not be read." : "The link was not opened.";
      jobPosting = { status: "failed", url: jobUrl, message: `${why} Please paste the job description yourself.`, description: "" };
    }
  }

  // Number the sources. Prefer the ones the notes actually mention.
  const mentioned = seen.sources.filter((s) => seen.notes.includes(s.url));
  const numbered = (mentioned.length ? mentioned : seen.sources.slice(0, 40)).map((s, i) => ({ id: i + 1, ...s }));

  // ── Phase 2: notes → brief (no tools, structured JSON) ──
  const { data, usage } = await askClaudeForJson({
    label: "brief",
    system: BRIEF_SYSTEM,
    prompt: briefPrompt({ company, role, notes: seen.notes, sources: numbered, jobPage }),
    schema: BRIEF_SCHEMA,
  });
  usages.push(usage);

  const brief = verifyBrief(data, numbered); // ← the code checks every source here
  if (jobPosting.status === "read" && jobPage) {
    jobPosting.description = String(data.jobDescription || "").trim();
    if (!jobPosting.description) {
      jobPosting = { ...jobPosting, status: "failed", message: "The page was opened, but no job description was found on it. Please paste it yourself." };
    }
  }

  const total = addUsage(...usages);
  console.log(`[research] done in ${Math.round((Date.now() - started) / 1000)}s: ${total.webSearches} searches, ${total.webFetches} pages, ` +
    `${brief.sources.length} sources used, ${brief.removedFacts} facts removed for missing sources, ~$${total.costUsd.toFixed(3)}`);

  return {
    company,
    role,
    createdAt: new Date().toISOString(),
    identity: brief.identity,
    sections: brief.sections,
    sources: brief.sources,
    removedFacts: brief.removedFacts,
    jobPosting,
    queries: seen.queries,
    stoppedEarly,
    briefText: briefToText(brief, { company, role }),
    usage: total,
  };
}
