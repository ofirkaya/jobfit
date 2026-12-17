// Tests for reading a job from its link (no internet needed: fake pages).
// Run with: npm test

import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanJobUrl, findJobPosting, htmlToText, keepLinesFromPage } from "../src/import/jobPage.js";

test("LinkedIn links become the public job page", () => {
  assert.equal(cleanJobUrl("https://www.linkedin.com/jobs/view/4012345678/?trk=abc"), "https://www.linkedin.com/jobs/view/4012345678/");
  assert.equal(cleanJobUrl("https://il.linkedin.com/jobs/view/devops-engineer-at-acme-4012345678"), "https://www.linkedin.com/jobs/view/4012345678/");
  assert.equal(cleanJobUrl("https://www.linkedin.com/jobs/collections/recommended/?currentJobId=4012345678"), "https://www.linkedin.com/jobs/view/4012345678/");
  assert.throws(() => cleanJobUrl("https://www.linkedin.com/feed/"), /not a single job/);
});

test("bad or unsafe links are refused", () => {
  assert.throws(() => cleanJobUrl(""), /Paste the link/);
  assert.throws(() => cleanJobUrl("hello"), /doesn't look like a web link/);
  assert.throws(() => cleanJobUrl("ftp://jobs.example.com/1"), /Only web links/);
  assert.throws(() => cleanJobUrl("http://localhost:3000/api/data"), /your own computer/);
  assert.throws(() => cleanJobUrl("http://192.168.1.1/"), /your own computer/);
  assert.equal(cleanJobUrl("https://jobs.example.com/devops?id=7"), "https://jobs.example.com/devops?id=7");
});

test("the standard JobPosting card is read exactly (free path)", () => {
  const description = "<p>We are hiring a DevOps Engineer.</p><ul><li>5+ years with Kubernetes</li><li>Terraform &amp; AWS</li></ul>";
  const html = `<html><head><script type="application/ld+json">${JSON.stringify({
    "@context": "https://schema.org", "@type": "JobPosting", title: "Senior DevOps Engineer",
    hiringOrganization: { "@type": "Organization", name: "Acme Cloud" }, description,
  })}</script></head><body>menu menu</body></html>`;
  const job = findJobPosting(html);
  assert.equal(job.jobTitle, "Senior DevOps Engineer");
  assert.equal(job.company, "Acme Cloud");
  assert.equal(job.description, "We are hiring a DevOps Engineer.\n\n- 5+ years with Kubernetes\n- Terraform & AWS");
});

test("JobPosting inside @graph is found; pages without one return null", () => {
  const html = `<script type="application/ld+json">{"@graph":[{"@type":"WebSite"},{"@type":"JobPosting","title":"PM","hiringOrganization":"Beta Ltd","description":"Own the roadmap."}]}</script>`;
  assert.deepEqual(findJobPosting(html), { jobTitle: "PM", company: "Beta Ltd", description: "Own the roadmap." });
  assert.equal(findJobPosting("<html><body>no card</body></html>"), null);
  assert.equal(findJobPosting(`<script type="application/ld+json">{broken</script>`), null);
});

test("page HTML becomes clean text without scripts or styles", () => {
  const text = htmlToText("<style>.x{}</style><h1>Backend Engineer</h1><script>alert(1)</script><p>Build APIs&nbsp;in Go.</p><ul><li>SQL</li></ul>");
  assert.equal(text, "Backend Engineer\n\nBuild APIs in Go.\n\n- SQL");
});

test("lines Claude returns that are NOT on the page are dropped", () => {
  const page = "About the role\nBuild APIs in Go.\n- 3+ years with PostgreSQL";
  const fromClaude = "Build APIs in Go.\n- 3+ years with PostgreSQL\n- Must know Rust (invented)";
  const { text, dropped } = keepLinesFromPage(fromClaude, page);
  assert.equal(text, "Build APIs in Go.\n- 3+ years with PostgreSQL");
  assert.equal(dropped, 1);
});
