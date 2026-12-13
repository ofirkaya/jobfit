// ─────────────────────────────────────────────────────────────
// The URLs the browser calls. Each route is thin: it reads the
// request, calls the workflow, and sends back JSON.
// ─────────────────────────────────────────────────────────────

import { Router } from "express";
import { config } from "../config.js";
import { startJob, fixJob, recheck } from "../workflow/tailorWorkflow.js";

export const api = Router();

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

// POST /api/fix   body: { cv, company, role, jd, problems, fixRound }
api.post("/fix", async (req, res) => {
  res.json(await fixJob(req.body, { problems: req.body.problems, fixRound: req.body.fixRound }));
});

// POST /api/review   body: { cv, company, role, jd, tailoredCv }
api.post("/review", async (req, res) => {
  res.json(await recheck(req.body, req.body.tailoredCv));
});
