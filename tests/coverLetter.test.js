// Tests for the cover letter checks (free: no Claude call).
// Run with: npm test

import { test } from "node:test";
import assert from "node:assert/strict";
import { checkLetter, letterToText, letterPrompt } from "../src/workflow/coverLetter.js";

const job = {
  cv: "Dana Levi\nWeb Developer, Studio Pixel (2023-2025)\n- Built 12 responsive websites with HTML, CSS and JavaScript.\n- Moved a client shop from WordPress to a custom React front end.",
  jd: "We need a Frontend Developer with 2+ years of React.",
  research: "Northwind Apps builds booking software for 300 clinics.",
};

const letter = (paragraphs, claims) => ({
  greeting: "Dear Hiring Team,",
  paragraphs,
  closing: "Best regards,",
  signature: "Dana Levi",
  claims,
});

test("letter parts become one text with the signature under the closing", () => {
  const text = letterToText(letter(["First.", "Second."], []));
  assert.equal(text, "Dear Hiring Team,\n\nFirst.\n\nSecond.\n\nBest regards,\nDana Levi");
});

test("an honest letter has no warnings", () => {
  const d = letter(
    ["I built 12 responsive websites at Studio Pixel.", "Your work for 300 clinics fits my React experience."],
    [{ sentence: "I built 12 responsive websites at Studio Pixel.", cvQuote: "Built 12 responsive websites" }],
  );
  assert.deepEqual(checkLetter(d, job), []);
});

test("a claim that is not in the CV is flagged", () => {
  const d = letter(
    ["I led a team of developers at Studio Pixel."],
    [{ sentence: "I led a team of developers at Studio Pixel.", cvQuote: "Led a team of developers" }],
  );
  const flags = checkLetter(d, job);
  assert.equal(flags.length, 1);
  assert.equal(flags[0].kind, "claim");
});

test("a number that is in no source is flagged", () => {
  const d = letter(["I cut page load time by 40% on 12 websites."], []);
  const flags = checkLetter(d, job);
  assert.deepEqual(flags.map((f) => [f.kind, f.text]), [["number", "40%"]]);
});

test("the research is sent as a separate, clearly marked block", () => {
  const p = letterPrompt({ ...job, role: "Frontend Developer", company: "Northwind Apps" });
  assert.match(p, /<original_cv>[\s\S]*<\/original_cv>/);
  assert.match(p, /<company_research>\nNorthwind Apps builds/);
});
