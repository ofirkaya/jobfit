// Free tests for the CV document (the CV split into parts for the template).
import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeCvDoc, cvDocToText } from "../src/shared/cvDocument.js";

const sample = {
  name: "DANA LEVI",
  headline: "WEB DEVELOPER",
  contact: [{ type: "email", text: "dana@example.com" }, { type: "fax", text: "123" }, { type: "phone", text: "" }],
  summary: "Builds websites.",
  experience: [{ title: "Web Developer", org: "Studio Pixel", dates: "2023 - 2025", bullets: ["Built sites.", ""] }],
  education: [{ title: "B.Sc. Information Systems", lines: ["2021"] }],
  skills: [{ group: "FRONTEND", items: "HTML, CSS" }],
  languages: ["Hebrew – Native"],
  extraSections: [{ heading: "Projects", entries: [] }],
};

test("normalizeCvDoc fixes unknown contact types and drops empty values", () => {
  const d = normalizeCvDoc(sample);
  assert.deepEqual(d.contact, [{ type: "email", text: "dana@example.com" }, { type: "other", text: "123" }]);
  assert.deepEqual(d.experience[0].bullets, ["Built sites."]);
  assert.equal(d.extraSections.length, 0); // a section with no entries is dropped
});

test("normalizeCvDoc survives garbage input", () => {
  const d = normalizeCvDoc("not an object");
  assert.equal(d.name, "");
  assert.deepEqual(d.experience, []);
});

test("cvDocToText produces a readable plain-text CV", () => {
  const text = cvDocToText(sample);
  assert.match(text, /^DANA LEVI\nWEB DEVELOPER\ndana@example.com/);
  assert.match(text, /WORK EXPERIENCE\nWeb Developer\nStudio Pixel \| 2023 - 2025\n- Built sites\./);
  assert.match(text, /SKILLS\nFRONTEND: HTML, CSS/);
});
