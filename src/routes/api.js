// ─────────────────────────────────────────────────────────────
// The URLs the browser calls. Each route is thin: it reads the
// request, calls the workflow, and sends back JSON.
// ─────────────────────────────────────────────────────────────

import { Router } from "express";
import { config } from "../config.js";
import { startJob, fixJob, recheck } from "../workflow/tailorWorkflow.js";
import { store } from "../storage/store.js";
import { FriendlyError } from "../lib/claude.js";
import { runResearch } from "../research/researchAgent.js";
import { importCvFile } from "../import/cvImport.js";
import { readJobFromLink } from "../import/jobPage.js";
import { writeCoverLetter } from "../workflow/coverLetter.js";

export const api = Router();

// ── Saving (data/jobfit.json) ───────────────────────────────

// Only these fields of a version are saved. Anything else the browser sends is ignored.
const VERSION_FIELDS = ["id", "date", "company", "role", "jd", "orig", "cv", "cvDoc", "changes", "keywords", "review", "fixRound", "usage", "researchBrief", "userApproved", "approvedAt", "editedSinceReview", "coverLetter"];

function cleanVersion(body) {
  const id = String(body?.id || "");
  if (!/^[\w-]{1,64}$/.test(id)) throw new FriendlyError("This version has an invalid id.", 400);
  const v = {};
  for (const key of VERSION_FIELDS) if (body[key] !== undefined) v[key] = body[key];
  v.id = id;
  v.researchBrief ??= null; // filled in by the research step later
  return v;
}

// POST /api/cv/import { fileName, data(base64) } → { text, kind, usage }
// Reads a PDF or Word CV and returns its text. The page then shows it so you can check it.
api.post("/cv/import", async (req, res) => {
  res.json(await importCvFile(req.body));
});

// POST /api/job/from-link { url } → { jobTitle, company, description, source, usage }
// Reads a job post (LinkedIn or any job site) so you don't have to copy it by hand.
api.post("/job/from-link", async (req, res) => {
  res.json(await readJobFromLink(req.body?.url));
});

// GET /api/data → your base CV and all saved versions
api.get("/data", async (req, res) => {
  const d = await store.read();
  res.json({ baseCv: d.baseCv, baseCvFile: d.baseCvFile || null, history: d.history });
});

// PUT /api/cv   body: { cv, file?: { name, edited } }   file = which file the CV came from
api.put("/cv", async (req, res) => {
  const f = req.body?.file;
  const file = f === undefined ? undefined : f ? { name: String(f.name || "").slice(0, 200), edited: Boolean(f.edited) } : null;
  await store.saveBaseCv(String(req.body?.cv || ""), file);
  res.json({ ok: true });
});

// PUT /api/history/:id   body: the version
api.put("/history/:id", async (req, res) => {
  const v = cleanVersion({ ...req.body, id: req.params.id });
  await store.saveVersion(v);
  res.json({ ok: true });
});

// DELETE /api/history/:id
api.delete("/history/:id", async (req, res) => {
  const removed = await store.deleteVersion(req.params.id);
  res.json({ ok: true, removed });
});

// POST /api/import-browser   body: { cv, hist }  (one-time move from the old browser storage)
api.post("/import-browser", async (req, res) => {
  const hist = Array.isArray(req.body?.hist) ? req.body.hist.filter((h) => /^[\w-]{1,64}$/.test(String(h?.id))).map(cleanVersion) : [];
  const imported = await store.importFromBrowser({ cv: String(req.body?.cv || ""), hist });
  res.json({ ok: true, imported });
});

// ── Research agent ──────────────────────────────────────────

// GET /api/research?company=Acme → the saved research for this company, or null
api.get("/research", async (req, res) => {
  res.json({ research: await store.getResearch(req.query.company) });
});

// POST /api/research   body: { company, role, jobUrl, website, jd }
// Runs the agent (costs money: web searches), saves the result for this company.
api.post("/research", async (req, res) => {
  const b = req.body || {};
  const research = await runResearch({
    company: String(b.company || "").trim(),
    role: String(b.role || "").trim(),
    jobUrl: String(b.jobUrl || "").trim(),
    website: String(b.website || "").trim(),
    jd: String(b.jd || "").trim().slice(0, 20000),
  });
  await store.saveResearch(research);
  res.json({ research });
});

// PUT /api/research   body: { company, briefText }  → save your edits to the brief
api.put("/research", async (req, res) => {
  const ok = await store.updateResearchText(String(req.body?.company || ""), String(req.body?.briefText || ""));
  if (!ok) throw new FriendlyError("There is no saved research for this company yet.", 404);
  res.json({ ok: true });
});

// ── Tailoring workflow ──────────────────────────────────────

// GET /api/status → lets the app show a warning if the key is missing.
api.get("/status", (req, res) => {
  res.json({
    model: config.model,
    hasApiKey: Boolean(process.env.ANTHROPIC_API_KEY),
    approvalScore: config.approvalScore,
    maxFixRounds: config.maxFixRounds,
  });
});

// POST /api/tailor   body: { cv, company, role, jd }
api.post("/tailor", async (req, res) => {
  res.json(await startJob(req.body));
});

// POST /api/fix   body: { cv, company, role, jd, problems, fixRound, cvDoc }
api.post("/fix", async (req, res) => {
  const { problems, fixRound, cvDoc, tailoredCv } = req.body;
  res.json(await fixJob(req.body, { problems, fixRound, cvDoc, tailoredCv }));
});

// POST /api/review   body: { cv, company, role, jd, cvDoc }  (or tailoredCv text for old versions)
api.post("/review", async (req, res) => {
  res.json(await recheck(req.body, { cvDoc: req.body.cvDoc, tailoredCv: req.body.tailoredCv }));
});

// POST /api/cover-letter   body: the job (cv = your ORIGINAL CV, jd, company, role, research)
// → { text, flags, claims, usage }
api.post("/cover-letter", async (req, res) => {
  res.json(await writeCoverLetter(req.body));
});
