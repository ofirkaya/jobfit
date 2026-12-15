// Free tests for the "what changed" comparison.
import { test } from "node:test";
import assert from "node:assert/strict";
import { compareCv } from "../src/shared/compare.js";

// Original text in a mixed-up order with hard line breaks, like text copied from a PDF.
const original = `SKILLS
Jira, Confluence, Git
Led a 7-person engineering team building developer
platforms used by 5,000 developers.
Answered customer chats every day.`;

test("a line that exists in the original (even across line breaks) is 'same'", () => {
  const r = compareCv(original, "- Led a 7-person engineering team building developer platforms used by 5,000 developers.");
  assert.equal(r.right[0].status, "same");
  assert.equal(r.stats.changedLines, 0);
});

test("reworded line: words not in the original are marked, small words are not", () => {
  const r = compareCv(original, "- Managed the developers with Jira and Kubernetes");
  const marked = r.right[0].parts.filter((p) => p.kind === "new").map((p) => p.text);
  assert.deepEqual(marked, ["Managed", "Kubernetes"]); // "the", "with", "and" are never marked
});

test("numbers not in the original are flagged; the same number written differently is not", () => {
  const r = compareCv(original, "Led a 7-person team for 5000 developers, 30% faster");
  assert.deepEqual(r.stats.newNumbers, ["30%"]);
  assert.ok(!r.stats.newNumbers.includes("5000"));
});

test("plural and capital letters do not count as new words", () => {
  const r = compareCv(original, "Developer platform");
  assert.equal(r.stats.newWords, 0);
});

test("original lines whose words disappeared are marked removed", () => {
  const r = compareCv(original, "Led a 7-person engineering team building developer platforms used by 5,000 developers.");
  const removed = r.left.filter((l) => l.removed).map((l) => l.text);
  assert.deepEqual(removed, ["Jira, Confluence, Git", "Answered customer chats every day."]);
});
