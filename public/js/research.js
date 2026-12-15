// ─────────────────────────────────────────────────────────────
// The research panel on the page (the agent itself runs on the server).
//   - loads saved research for the company you type (free, no API call)
//   - "Research the company" / "Research again" runs the agent (costs money)
//   - shows warnings: unclear company, job link not readable, research stopped early
//   - the brief is editable; your edits are saved and used for tailoring
// ─────────────────────────────────────────────────────────────

import { callApi } from "./api.js";

const $ = (id) => document.getElementById(id);
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

let current = null;     // the research shown in the panel
let freshUsage = null;  // cost of a research run that is not yet counted in a job
let busy = false;
let hooks = { say: () => {}, showError: () => {}, onBusy: () => {} };

/** Call once at start-up. hooks: { say, showError, onBusy(on) } */
export function initResearch(h) {
  hooks = { ...hooks, ...h };
  $("rGo").onclick = runResearch;

  // When you type a company name, look for saved research (after a short pause).
  let t;
  $("company").addEventListener("input", () => { clearTimeout(t); t = setTimeout(loadSaved, 600); });

  // Save your edits to the brief (after a short pause).
  let e;
  $("brief").addEventListener("input", () => {
    clearTimeout(e);
    e = setTimeout(() => {
      if (!current) return;
      current.briefText = $("brief").value;
      callApi("research", { company: current.company, briefText: current.briefText }, "PUT")
        .catch((err) => hooks.showError("Could not save your research edits: " + err.message));
    }, 800);
  });
  loadSaved();
}

/** For the tailoring step: the brief text if "Use this research" is ticked, plus the cost of a fresh run. */
export function getResearchForTailoring() {
  if (!current || !$("rUse").checked) return { text: "", usage: null };
  const text = $("brief").value.trim();
  const usage = freshUsage;
  freshUsage = null; // the research cost is counted once, in the first job that uses it
  return { text, usage };
}

export function setResearchLocked(on) {
  $("rGo").disabled = on || busy;
}

async function loadSaved() {
  const company = $("company").value.trim();
  if (busy) return;
  if (!company) { show(null); return; }
  try {
    const { research } = await callApi(`research?company=${encodeURIComponent(company)}`);
    if (research) freshUsage = null;
    show(research, { fresh: false });
  } catch (err) {
    hooks.showError(err.message);
  }
}

async function runResearch() {
  if (busy) return;
  const company = $("company").value.trim();
  if (!company) { hooks.say("Enter the company name first."); $("company").focus(); return; }

  busy = true;
  $("rGo").disabled = true;
  hooks.onBusy(true);
  hooks.showError("");
  $("rStatus").textContent = "Researching… The agent is searching the web (up to 3 minutes).";
  try {
    const { research } = await callApi("research", {
      company,
      role: $("role").value.trim(),
      jobUrl: $("jobUrl").value.trim(),
      website: $("website").value.trim(),
      jd: $("jd").value.trim(),
    });
    freshUsage = research.usage;
    show(research, { fresh: true });
  } catch (err) {
    hooks.showError(err.message);
    show(current, { fresh: false });
  } finally {
    busy = false;
    $("rGo").disabled = false;
    hooks.onBusy(false);
  }
}

function notice(kind, title, extra) {
  const box = el("div", "notice " + kind);
  box.append(el("strong", null, title));
  if (extra) box.append(extra);
  return box;
}

// Show a research result (or the empty state) in the panel.
function show(r, { fresh = false } = {}) {
  current = r;
  const alerts = $("rAlerts");
  alerts.replaceChildren();
  $("rBody").hidden = !r;
  $("rGo").textContent = r ? "Research again" : "Research the company";

  if (!r) {
    $("rStatus").textContent = "Enter the company name, then research it, or skip this and tailor straight away.";
    $("rUse").checked = false;
    return;
  }

  const date = new Date(r.createdAt).toLocaleDateString();
  const u = r.usage || {};
  $("rStatus").textContent = fresh
    ? `Research done: ${u.webSearches} searches, ${u.webFetches || 0} pages read, ~$${(u.costUsd || 0).toFixed(2)}.`
    : `Saved research for ${r.company} from ${date}. Reused for free. Select "Research again" for fresh results (costs money).`;

  // Company not clearly identified → ask, and do not use it automatically.
  if (r.identity?.status === "ambiguous") {
    const list = el("ul");
    (r.identity.candidates || []).forEach((c) => {
      const li = el("li");
      li.append(el("strong", null, c.name), ` – ${c.description} `);
      if (/^https?:\/\//.test(c.url)) {
        const a = el("a", null, "(link)");
        a.href = c.url; a.target = "_blank"; a.rel = "noopener noreferrer";
        li.append(a);
      }
      list.append(li);
    });
    const wrap = el("div");
    wrap.append(el("p", null, r.identity.question || "Which company do you mean?"), list,
      el("p", null, "Add the company website (or a job link) above, then select \"Research again\"."));
    alerts.append(notice("warn", "The research could not tell which company you mean.", wrap));
  } else if (r.identity?.status === "not_found") {
    alerts.append(notice("warn", "The company could not be found online.", el("p", null, r.identity.note || "Check the spelling or add the company website, then research again.")));
  }

  // The job link
  const jp = r.jobPosting || {};
  if (fresh && jp.status === "failed") {
    alerts.append(notice("warn", "The job link could not be read.", el("p", null, jp.message)));
  } else if (fresh && jp.status === "read") {
    if (jp.description && !$("jd").value.trim()) {
      $("jd").value = jp.description;
      alerts.append(notice("ok", "The job description was filled in from the job link. Check it before tailoring."));
    } else {
      alerts.append(notice("ok", "The job link was read."));
    }
  }
  if (r.stoppedEarly) alerts.append(notice("warn", "The research stopped early.", el("p", null, r.stoppedEarly)));

  $("brief").value = r.briefText || "";
  $("rUse").checked = r.identity?.status === "clear";

  const q = $("rQueries");
  q.replaceChildren();
  (r.queries || []).forEach((x) => q.append(el("li", null, x)));
  $("rQCount").textContent = `(${(r.queries || []).length})`;
}
