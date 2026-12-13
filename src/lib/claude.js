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
 * Ask Claude a question and get back JSON that matches `schema`.
 *
 * @param {object} opts
 * @param {string} opts.label   short name for the terminal log, e.g. "tailor"
 * @param {string} opts.system  the rules (system prompt)
 * @param {string} opts.prompt  the actual content (CV, job, ...)
 * @param {object} opts.schema  JSON schema the answer must follow
 */
export async function askClaudeForJson({ label, system, prompt, schema }) {
  const request = {
    model: config.model,
    max_tokens: config.maxOutputTokens,
    output_config: {
      effort: config.effort,
      // Structured outputs: the API guarantees the answer is valid JSON in this shape.
      format: { type: "json_schema", schema },
    },
    system,
    messages: [{ role: "user", content: prompt }],
  };

  if (config.useRefusalFallback) {
    // If the safety filter wrongly declines, the API retries on a fallback model.
    request.betas = ["server-side-fallback-2026-07-01"];
    request.fallbacks = "default";
  }

  let response;
  try {
    response = await getClient().beta.messages.create(request);
  } catch (err) {
    throw toFriendlyError(err);
  }

  const usage = summarizeUsage(response.usage);
  logUsage(label, usage);

  // Check WHY Claude stopped before reading the answer.
  if (response.stop_reason === "refusal") {
    throw new FriendlyError(
      "Claude declined this request. Check that the CV and job text are normal job-application content and try again.",
      422,
    );
  }
  if (response.stop_reason === "max_tokens") {
    throw new FriendlyError(
      "Claude's answer was cut off because it was too long. Try a shorter CV or job description.",
      422,
    );
  }

  // The JSON answer is in the text block(s).
  const text = response.content
    .filter((block) => block.type === "text")
    .map((block) => block.text)
    .join("");

  try {
    return { data: JSON.parse(text), usage };
  } catch {
    throw new FriendlyError("Claude sent back an answer the app could not read. Please try again.", 502);
  }
}

// Keep only the numbers we care about, and add a dollar estimate.
export function summarizeUsage(u = {}) {
  const inputTokens =
    (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0);
  const outputTokens = u.output_tokens || 0;
  const webSearches = u.server_tool_use?.web_search_requests || 0;

  const price = config.pricing[config.model] || { inputPerMillion: 0, outputPerMillion: 0 };
  const costUsd =
    (inputTokens / 1e6) * price.inputPerMillion +
    (outputTokens / 1e6) * price.outputPerMillion +
    (webSearches / 1000) * config.pricing.webSearchPerThousand;

  return { inputTokens, outputTokens, webSearches, costUsd: Math.round(costUsd * 10000) / 10000 };
}

function logUsage(label, u) {
  console.log(
    `[claude] ${label.padEnd(8)} in=${u.inputTokens} out=${u.outputTokens} ` +
      `searches=${u.webSearches} ~$${u.costUsd.toFixed(4)}`,
  );
}

// Turn SDK errors into messages a person can act on.
// Order matters: most specific error types first.
export function toFriendlyError(err) {
  console.error("[claude] error:", err?.name, err?.status ?? "", err?.message);

  if (err instanceof FriendlyError) return err;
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
