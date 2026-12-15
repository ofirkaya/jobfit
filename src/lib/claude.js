// ─────────────────────────────────────────────────────────────
// The ONE place where JobFit talks to Claude.
//
// Every other file calls askClaudeForJson() and gets back:
//   { data, usage }
// This file takes care of:
//   - creating the Anthropic client (it reads ANTHROPIC_API_KEY from .env)
//   - asking for JSON that matches a schema ("structured outputs")
//   - logging token usage + cost in the terminal
//   - turning technical errors into friendly messages for the app
// ─────────────────────────────────────────────────────────────

import Anthropic from "@anthropic-ai/sdk";
import { config } from "../config.js";

// An error whose message is safe and friendly to show in the app.
export class FriendlyError extends Error {
  constructor(message, status = 500) {
    super(message);
    this.status = status;
  }
}

// Create the client only once, the first time we need it.
let client = null;
function getClient() {
  if (!client) client = new Anthropic(); // finds the key in process.env automatically
  return client;
}

/**
 * Send one request to Claude. Adds the model and the refusal fallback,
 * logs the usage, and turns errors into friendly ones.
 * Used by askClaudeForJson() below and by the research agent.
 *
 * @param {object} request  Messages API request (without "model")
 * @param {object} opts
 * @param {string} opts.label        short name for the terminal log
 * @param {AbortSignal} [opts.signal] lets the caller stop the request (time limit)
 * @returns {{ response, usage }}
 */
export async function callClaude(request, { label, signal } = {}) {
  const full = { model: config.model, max_tokens: config.maxOutputTokens, ...request };
  if (config.useRefusalFallback) {
    // If the safety filter wrongly declines, the API retries on a fallback model.
    full.betas = ["server-side-fallback-2026-07-01"];
    full.fallbacks = "default";
  }

  let response;
  try {
    response = await getClient().beta.messages.create(full, signal ? { signal } : undefined);
  } catch (err) {
    throw toFriendlyError(err);
  }

  const usage = summarizeUsage(response.usage);
  logUsage(label || "call", usage);

  if (response.stop_reason === "refusal") {
    throw new FriendlyError(
      "Claude declined this request. Check that the text is normal job-application content and try again.",
      422,
    );
  }
  return { response, usage };
}

/** All text blocks of a response joined together. */
export function responseText(response) {
  return response.content.filter((b) => b.type === "text").map((b) => b.text).join("");
}

/**
 * Ask Claude a question and get back JSON that matches `schema`.
 *
 * @param {object} opts
 * @param {string} opts.label   short name for the terminal log, e.g. "tailor"
 * @param {string} opts.system  the rules (system prompt)
 * @param {string} opts.prompt  the actual content (CV, job, ...)
 * @param {object} opts.schema  JSON schema the answer must follow
 */
export async function askClaudeForJson({ label, system, prompt, schema }) {
  const { response, usage } = await callClaude(
    {
      output_config: {
        effort: config.effort,
        // Structured outputs: the API guarantees the answer is valid JSON in this shape.
        format: { type: "json_schema", schema },
      },
      system,
      messages: [{ role: "user", content: prompt }],
    },
    { label },
  );

  if (response.stop_reason === "max_tokens") {
    throw new FriendlyError(
      "Claude's answer was cut off because it was too long. Try a shorter CV or job description.",
      422,
    );
  }

  try {
    return { data: JSON.parse(responseText(response)), usage };
  } catch {
    throw new FriendlyError("Claude sent back an answer the app could not read. Please try again.", 502);
  }
}

// Keep only the numbers we care about, and add a dollar estimate.
// Web fetch (reading a page) has no extra charge beyond tokens; web search costs per search.
export function summarizeUsage(u = {}) {
  const inputTokens =
    (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0);
  const outputTokens = u.output_tokens || 0;
  const webSearches = u.server_tool_use?.web_search_requests || 0;
  const webFetches = u.server_tool_use?.web_fetch_requests || 0;

  const price = config.pricing[config.model] || { inputPerMillion: 0, outputPerMillion: 0 };
  const costUsd =
    (inputTokens / 1e6) * price.inputPerMillion +
    (outputTokens / 1e6) * price.outputPerMillion +
    (webSearches / 1000) * config.pricing.webSearchPerThousand;

  return { inputTokens, outputTokens, webSearches, webFetches, costUsd: Math.round(costUsd * 10000) / 10000 };
}

/** Add up several usage summaries. calls = how many Claude requests. */
export function addUsage(...list) {
  return list.reduce(
    (sum, u) => ({
      inputTokens: sum.inputTokens + (u.inputTokens || 0),
      outputTokens: sum.outputTokens + (u.outputTokens || 0),
      webSearches: sum.webSearches + (u.webSearches || 0),
      webFetches: sum.webFetches + (u.webFetches || 0),
      costUsd: Math.round((sum.costUsd + (u.costUsd || 0)) * 10000) / 10000,
      calls: sum.calls + (u.calls || 1),
    }),
    { inputTokens: 0, outputTokens: 0, webSearches: 0, webFetches: 0, costUsd: 0, calls: 0 },
  );
}

function logUsage(label, u) {
  console.log(
    `[claude] ${label.padEnd(8)} in=${u.inputTokens} out=${u.outputTokens} ` +
      `searches=${u.webSearches} fetches=${u.webFetches} ~$${u.costUsd.toFixed(4)}`,
  );
}

// Turn SDK errors into messages a person can act on.
// Order matters: most specific error types first.
export function toFriendlyError(err) {
  console.error("[claude] error:", err?.name, err?.status ?? "", err?.message);

  if (err instanceof FriendlyError) return err;
  if (err instanceof Anthropic.APIUserAbortError) {
    return new FriendlyError("This took longer than the time limit and was stopped. Try again, or skip this step.", 504);
  }
  if (err instanceof Anthropic.CredentialsError || err instanceof Anthropic.AuthenticationError) {
    return new FriendlyError(
      "No valid Anthropic API key. Create a file named .env in the jobfit folder with ANTHROPIC_API_KEY=your-key, then restart the app (npm start).",
      401,
    );
  }
  if (err instanceof Anthropic.PermissionDeniedError) {
    return new FriendlyError("Your API key is not allowed to use this model or feature.", 403);
  }
  if (err instanceof Anthropic.PaymentRequiredError) {
    return new FriendlyError("Your Anthropic account has no credit left. Add credit at console.anthropic.com.", 402);
  }
  if (err instanceof Anthropic.RateLimitError) {
    return new FriendlyError("Too many requests right now. Wait a minute and try again.", 429);
  }
  if (err instanceof Anthropic.OverloadedError) {
    return new FriendlyError("Claude is very busy right now. Try again in a minute.", 503);
  }
  if (err instanceof Anthropic.BadRequestError) {
    return new FriendlyError(`The request to Claude was rejected: ${err.message}`, 400);
  }
  if (err instanceof Anthropic.APIConnectionTimeoutError) {
    return new FriendlyError("Claude took too long to answer. Try again.", 504);
  }
  if (err instanceof Anthropic.APIConnectionError) {
    return new FriendlyError("Cannot reach Claude. Check your internet connection.", 503);
  }
  if (err instanceof Anthropic.APIError) {
    return new FriendlyError(`Claude API error (${err.status}). Try again in a moment.`, 502);
  }
  return new FriendlyError("Something unexpected went wrong. See the terminal for details.", 500);
}
