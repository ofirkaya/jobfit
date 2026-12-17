// Free tests for the research agent's safety rules. No API calls.
import { test } from "node:test";
import assert from "node:assert/strict";
import { verifyBrief, briefToText } from "../src/research/brief.js";
import { collectFromResponses, sameUrl } from "../src/research/researchAgent.js";
import { companyKey } from "../src/storage/store.js";

const sources = [
  { id: 1, title: "About Acme", url: "https://acme.example/about" },
  { id: 2, title: "Acme news", url: "https://news.example/acme" },
];

test("a fact without a real source is removed", () => {
  const b = verifyBrief({
    sections: [{
      key: "what_they_do", confidence: "high",
      facts: [
        { text: "Acme makes rockets.", sourceIds: [1] },
        { text: "Acme has 9000 staff.", sourceIds: [] },   // no source → removed
        { text: "Acme loves Python.", sourceIds: [99] },   // source 99 does not exist → removed
      ],
    }],
  }, sources);
  const s = b.sections.find((x) => x.key === "what_they_do");
  assert.deepEqual(s.facts.map((f) => f.text), ["Acme makes rockets."]);
  assert.equal(b.removedFacts, 2);
});

test("high confidence needs 2 different sources; one source becomes medium", () => {
  const b = verifyBrief({ sections: [{ key: "what_they_do", confidence: "high", facts: [{ text: "x", sourceIds: [1] }] }] }, sources);
  assert.equal(b.sections[0].confidence, "medium");
});

test("every section exists; an empty one says 'No public information found'", () => {
  const b = verifyBrief({ sections: [] }, sources);
  assert.equal(b.sections.length, 7);
  const tech = b.sections.find((s) => s.key === "tech_stack");
  assert.equal(tech.confidence, "none");
  assert.match(tech.notFound, /No public information found/);
  assert.equal(b.sources.length, 0); // unused sources are not listed
});

test("brief text shows facts with source numbers and the sources list", () => {
  const b = verifyBrief({ sections: [{ key: "recent_news", confidence: "medium", facts: [{ text: "Raised money.", sourceIds: [2] }] }] }, sources);
  const text = briefToText(b, { company: "Acme" });
  assert.match(text, /RECENT NEWS \[confidence: medium\]\n- Raised money\. \[2\]/);
  assert.match(text, /SOURCES\n\[2\] Acme news — https:\/\/news\.example\/acme/);
});

test("collects search results, a failed job link, and cited URLs from the agent's responses", () => {
  const responses = [{
    content: [
      { type: "server_tool_use", id: "s1", name: "web_search", input: { query: "Acme company" } },
      { type: "web_search_tool_result", tool_use_id: "s1", content: [{ type: "web_search_result", url: "https://acme.example/about", title: "About Acme" }] },
      { type: "server_tool_use", id: "f1", name: "web_fetch", input: { url: "https://jobs.example/123" } },
      { type: "web_fetch_tool_result", tool_use_id: "f1", content: { type: "web_fetch_tool_result_error", error_code: "url_not_accessible" } },
      { type: "text", text: "Acme makes rockets.", citations: [{ url: "https://acme.example/about", title: "About Acme" }] },
    ],
  }];
  const seen = collectFromResponses(responses);
  assert.deepEqual(seen.queries, ["Acme company"]);
  assert.equal(seen.sources.length, 1);
  assert.equal(seen.fetches[0].ok, false);
  assert.equal(seen.fetches[0].errorCode, "url_not_accessible");
  assert.equal(seen.fetches[0].requested, "https://jobs.example/123");
  assert.match(seen.notes, /source: https:\/\/acme\.example\/about/);
});

test("a search error (object instead of list) does not crash", () => {
  const seen = collectFromResponses([{ content: [{ type: "web_search_tool_result", tool_use_id: "x", content: { type: "web_search_tool_result_error", error_code: "max_uses_exceeded" } }] }]);
  assert.equal(seen.sources.length, 0);
});

test("URLs and company names are compared loosely", () => {
  assert.ok(sameUrl("https://www.Acme.example/jobs/", "http://acme.example/jobs"));
  assert.ok(!sameUrl("", ""));
  assert.equal(companyKey("  Acme   Inc. "), companyKey("acme inc."));
});
