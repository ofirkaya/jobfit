// Free tests: they check our own logic and never call Claude.
// Run with:  npm test

import { test } from "node:test";
import assert from "node:assert/strict";
import Anthropic from "@anthropic-ai/sdk";
import { validateJob, fixJob } from "../src/workflow/tailorWorkflow.js";
import { summarizeUsage, toFriendlyError, FriendlyError } from "../src/lib/claude.js";
import { config } from "../src/config.js";

const longText = "x".repeat(200);

test("validateJob rejects a CV that is too short", () => {
  assert.throws(() => validateJob({ cv: "short", jd: longText }), /CV first/);
});

test("validateJob rejects a CV that is too long instead of cutting it", () => {
  assert.throws(() => validateJob({ cv: "x".repeat(config.maxCvChars + 1), jd: longText }), /very long/);
});

test("validateJob trims and keeps company and role", () => {
  const job = validateJob({ cv: longText, jd: longText, company: "  Acme ", role: " Dev " });
  assert.equal(job.company, "Acme");
  assert.equal(job.role, "Dev");
});

test("fixJob refuses after the maximum number of rounds (no API call made)", async () => {
  await assert.rejects(
    fixJob({ cv: longText, jd: longText }, { problems: [{ text: "x" }], fixRound: config.maxFixRounds }),
    /already ran/,
  );
});

test("summarizeUsage counts tokens and web searches", () => {
  const u = summarizeUsage({
    input_tokens: 1000,
    cache_read_input_tokens: 500,
    output_tokens: 200,
    server_tool_use: { web_search_requests: 3 },
  });
  assert.equal(u.inputTokens, 1500);
  assert.equal(u.outputTokens, 200);
  assert.equal(u.webSearches, 3);
  assert.ok(u.costUsd > 0);
});

test("a missing API key becomes a friendly message", () => {
  const e = toFriendlyError(new Anthropic.CredentialsError("no key"));
  assert.ok(e instanceof FriendlyError);
  assert.equal(e.status, 401);
  assert.match(e.message, /\.env/);
});

test("normalizeProblems: invented facts are always critical, and critical comes first", async () => {
  const { normalizeProblems } = await import("../src/workflow/tailorWorkflow.js");
  const out = normalizeProblems([
    { type: "clarity", severity: "minor", text: "wording" },
    { type: "fabrication", severity: "minor", text: "fake employer" }, // Claude said minor: we override
    { type: "match", severity: "weird", text: "unknown severity" },
  ]);
  assert.deepEqual(out.map((p) => p.severity), ["critical", "major", "minor"]);
  assert.equal(out[0].text, "fake employer");
});
