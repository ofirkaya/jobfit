// ─────────────────────────────────────────────────────────────
// JobFit settings. Everything you might want to change is here.
// ─────────────────────────────────────────────────────────────

export const config = {
  // Web server port. http://localhost:3000
  port: Number(process.env.PORT) || 3000,

  // Which Claude model to use for every call.
  // "claude-sonnet-5-5" is the cheaper option ($2 / $10 per million tokens).
  // For the strongest (and pricier) model, use "claude-opus-5-5" ($4 / $20).
  model: "claude-sonnet-5-5",

  // How hard Claude thinks before answering: "low" | "medium" | "high".
  // Higher = better quality but more tokens (more cost).
  effort: "medium",

  // Max length of one answer from Claude, in tokens. A tailored CV is ~1-3k tokens.
  maxOutputTokens: 16000,

  // If Claude's safety filter wrongly declines a request, the API retries it
  // on a fallback model automatically. Set to false to turn this off.
  useRefusalFallback: true,

  // ── Tailoring + review workflow ──
  approvalScore: 80, // reviewer must give at least this score to approve
  maxFixRounds: 2, // "Fix these problems" can run at most this many times per job

  // ── Input size limits (characters). We refuse instead of silently cutting text. ──
  maxCvChars: 25000,
  maxJobChars: 20000,
  maxUploadBytes: 5 * 1024 * 1024, // largest CV file you can upload (PDF or Word): 5 MB

  // ── Research agent ──
  // The agent decides by itself what to search, but ALWAYS inside these limits.
  research: {
    maxSearches: 10, // hard limit on web searches per research run (each costs ~1 cent)
    maxFetches: 5, // max web pages it may open and read (no extra charge, only tokens)
    fetchMaxTokens: 15000, // a page longer than this is cut (keeps token cost down)
    maxResumes: 4, // the API may pause a long research; we continue at most this many times
    timeoutMs: 180000, // stop the whole research after 3 minutes
  },

  // ── Prices in US dollars, used only to SHOW an estimate in the app. ──
  // Check https://www.anthropic.com/pricing if these look out of date.
  pricing: {
    "claude-sonnet-5-5": { inputPerMillion: 2, outputPerMillion: 10 },
    "claude-opus-5-5": { inputPerMillion: 4, outputPerMillion: 20 },
    webSearchPerThousand: 10,
  },
};
