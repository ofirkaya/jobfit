// ─────────────────────────────────────────────────────────────
// JobFit page logic (runs in the browser).
// It shows things and calls our server. All Claude calls happen on the server.
// ─────────────────────────────────────────────────────────────

import { callApi } from "./api.js";
import { renderCvPage, renderPlainPage, setByPath, printCvAsPdf, printLetterAsPdf } from "./cvTemplate.js";
import { cvDocToText } from "/shared/cvDocument.js";
import { compareCv } from "/shared/compare.js";
import { initResearch, getResearchForTailoring, setResearchLocked } from "./research.js";

// ── State ──
// Your CV and history are saved by the server in data/jobfit.json.
// "jobfit-v1" is the OLD browser storage; it is moved to the file once, then cleared.
const OLD_BROWSER_KEY = "jobfit-v1";
const state = { cv: "", cvFile: null, hist: [] };
let cur = null; // the job you are working on right now
let busy = false;
let settings = { approvalScore: 80, maxFixRounds: 2 };

// ── Small helpers ──
const $ = (id) => document.getElementById(id);
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}
function say(text) { $("msg").textContent = text || ""; }
function showError(text) {
  $("alert").textContent = text || "";
  $("alert").hidden = !text;
  if (text) $("alert").scrollIntoView({ behavior: "smooth", block: "center" });
}
function lock(on) {
  busy = on;
  ["go", "ex", "fix", "recheck", "clGo"].forEach((id) => { if ($(id)) $(id).disabled = on; });
  setResearchLocked(on); // no research while tailoring
}
// Load your CV and history from the server (data/jobfit.json).
async function load() {
  await moveOldBrowserData();
  const d = await callApi("data");
  state.cv = d.baseCv || "";
  state.cvFile = d.baseCvFile || null;
  state.hist = d.history || [];
}

// One time only: if this browser still has data from before step 2, send it to the file.
async function moveOldBrowserData() {
  let old = null;
  try { old = JSON.parse(localStorage.getItem(OLD_BROWSER_KEY) || "null"); } catch { /* broken: ignore */ }
  if (!old) return;
  const r = await callApi("import-browser", { cv: old.cv || "", hist: old.hist || [] });
  localStorage.removeItem(OLD_BROWSER_KEY); // only removed after the server saved it
  if (r.imported) say(`Moved ${r.imported} saved CV version(s) from the browser into data/jobfit.json.`);
}

// Save helpers. A failed save shows the red message but never loses what is on screen.
async function saveCv(cv) {
  state.cv = cv;
  try { await callApi("cv", { cv, file: state.cvFile }, "PUT"); } catch (e) { showError("Could not save your CV: " + e.message); }
}
async function saveVersion(v) {
  try { await callApi(`history/${v.id}`, v, "PUT"); } catch (e) { showError("Could not save this version: " + e.message); }
}

// Add the cost of one server answer to the current job's running total.
function addCost(usage) {
  if (!usage) return;
  const t = cur.usage || { inputTokens: 0, outputTokens: 0, webSearches: 0, costUsd: 0, calls: 0 };
  cur.usage = {
    inputTokens: t.inputTokens + usage.inputTokens,
    outputTokens: t.outputTokens + usage.outputTokens,
    webSearches: t.webSearches + usage.webSearches,
    costUsd: Math.round((t.costUsd + usage.costUsd) * 10000) / 10000,
    calls: t.calls + usage.calls,
  };
}
function renderCost() {
  const u = cur?.usage;
  const box = $("cost");
  box.replaceChildren();
  if (!u) return;
  box.append(
    "Cost of this job so far: ",
    el("strong", null, `~$${u.costUsd.toFixed(3)}`),
    ` · ${u.calls} Claude calls · ${u.inputTokens.toLocaleString()} input + ${u.outputTokens.toLocaleString()} output tokens · ${u.webSearches} web searches`,
  );
}

// The job text sent to the server with every request.
function jobPayload() {
  return { cv: cur.orig, jd: cur.jd, company: cur.company, role: cur.role, research: cur.researchBrief || "" };
}

// ── Render the result ──
function showResult() {
  $("result").hidden = false;
  $("rsub").textContent = [cur.role, cur.company].filter(Boolean).join(" at ");
  renderPreview();
  renderLetter();

  const changes = $("chg");
  changes.replaceChildren();
  cur.changes.forEach((c) => changes.append(el("li", null, c)));
  if (!cur.changes.length) changes.append(el("li", null, "No change list was returned."));

  const kw = $("kw");
  kw.replaceChildren();
  cur.keywords.forEach((k) => kw.append(el("span", "chip", k)));

  // Show how many items are inside each folded section
  $("chgCount").textContent = `(${cur.changes.length})`;
  $("kwCount").textContent = `(${cur.keywords.length})`;
  $("rv").scrollTop = 0; // start the review panel at the top
  renderDiff();
  renderApproval();
  renderCost();
}

// ── The designed CV preview ──
// Old versions (saved before the template) only have plain text, so they show as plain text.
function renderPreview() {
  const box = $("preview");
  const page = cur.cvDoc
    ? renderCvPage(cur.cvDoc, { editable: true, onEdit: onCvEdit })
    : renderPlainPage(cur.cv);
  box.replaceChildren(page);
  box.scrollTop = 0;
  fitPreview();
}

// Scale the A4 page (794px wide) down so it fits the card.
function fitPreview() {
  const box = $("preview");
  const page = box.querySelector(".cv-page");
  if (page && box.clientWidth) page.style.zoom = Math.min(1, (box.clientWidth - 22) / 794);
}
window.addEventListener("resize", fitPreview);

// You edited a text in the preview: update the CV, mark the review as out of date, save.
let editTimer;
let diffTimer;
function onCvEdit(path, text) {
  setByPath(cur.cvDoc, path, text);
  cur.cv = cvDocToText(cur.cvDoc);
  // The text changed, so an earlier approval no longer counts.
  if (cur.userApproved) { cur.userApproved = false; cur.approvedAt = null; renderApproval(); }
  clearTimeout(diffTimer);
  diffTimer = setTimeout(renderDiff, 500);
  if (!cur.editedSinceReview) { cur.editedSinceReview = true; renderReview(); }
  clearTimeout(editTimer);
  editTimer = setTimeout(() => saveVersion(cur), 800);
}

// ── "What changed": your original CV next to the tailored CV ──
function renderDiff() {
  if (!cur) return;
  highlightIndex = -1;
  const result = compareCv(cur.orig, cur.cv);
  const { stats } = result;

  const left = $("diffLeft");
  left.replaceChildren(...result.left.map((l) => el("div", "dl " + (l.removed ? "removed" : "same"), l.text || " ")));

  const right = $("diffRight");
  right.replaceChildren(...result.right.map((line) => {
    const row = el("div", "dl " + (line.status === "blank" ? "same" : line.status));
    if (line.status === "blank") row.textContent = " ";
    line.parts.forEach((p) => row.append(p.kind === "same" ? document.createTextNode(p.text) : el("span", "w-" + p.kind, p.text)));
    return row;
  }));

  const box = $("diffStats");
  box.replaceChildren(
    `${stats.changedLines} lines reworded or moved · ${stats.newWords} words not in your CV · ` +
      `${stats.newNumbers.length} numbers not in your CV · ${stats.removedLines} lines left out.`,
  );
  if (stats.newNumbers.length) {
    box.append(" ", el("strong", "w-number", `Check these numbers: ${stats.newNumbers.join(", ")}`));
  }
}

// "Next highlight": jump to each number or word that is not in your CV, one after another.
// Numbers first, because an invented number is the most serious kind of change.
let highlightIndex = -1;
$("diffNext").onclick = () => {
  const box = $("diffRight");
  const marks = [...box.querySelectorAll(".w-number"), ...box.querySelectorAll(".w-new")];
  if (!marks.length) { say("Nothing is highlighted: no new words or numbers."); return; }
  highlightIndex = (highlightIndex + 1) % marks.length;
  const mark = marks[highlightIndex];
  box.scrollTop = mark.offsetTop - box.offsetTop - box.clientHeight / 3;
  marks.forEach((m) => (m.style.outline = ""));
  mark.style.outline = "2px solid var(--acc)";
  say(`Highlight ${highlightIndex + 1} of ${marks.length}.`);
};

// ── Your approval. You are the final approver, not the reviewer. ──
const EXPORT_BUTTONS = ["dpdf", "copy", "dtxt", "ddoc"];
function renderApproval() {
  const bar = $("approveBar");
  bar.replaceChildren();
  const ok = Boolean(cur?.userApproved);

  EXPORT_BUTTONS.forEach((id) => {
    $(id).disabled = !ok;
    $(id).title = ok ? "" : "Approve the changes first (below the comparison)";
  });

  if (ok) {
    const p = el("p");
    p.append(el("span", "approved-mark", "✓ You approved these changes"), ` on ${new Date(cur.approvedAt).toLocaleString()}. Copy and download are unlocked.`);
    const undo = el("button", "btn ghost", "Undo approval");
    undo.type = "button";
    undo.onclick = () => setApproved(false);
    bar.append(p, undo);
    return;
  }

  // Extra caution when the reviewer was not happy or your edits were not re-checked.
  const warnings = [];
  if (cur?.review && !cur.review.approved) warnings.push("the reviewer did not approve this version");
  if (cur?.editedSinceReview) warnings.push("your latest edits were not re-checked");
  const p = el("p", null, "Read both sides. When you are happy that every change is true and good, approve it. Copy and download unlock after you approve.");
  if (warnings.length) p.append(" ", el("strong", null, `Note: ${warnings.join(" and ")}.`));
  const btn = el("button", "btn", "I approve these changes");
  btn.type = "button";
  btn.onclick = () => setApproved(true);
  bar.append(p, btn);
}

function setApproved(on) {
  if (!cur) return;
  cur.userApproved = on;
  cur.approvedAt = on ? new Date().toISOString() : null;
  renderApproval();
  snapshot(); // saved with the version, and shown in the history list
}

function listBlock(box, title, items, make) {
  if (!items.length) return;
  const d = el("div");
  d.append(el("h3", null, title));
  const ul = el("ul", "list");
  items.forEach((i) => ul.append(make(i)));
  d.append(ul);
  box.append(d);
}

// ── Problems, colored by severity ──
// critical = red (must fix), major = orange (hurts the application), minor = blue (polish)
const SEVERITIES = [
  { key: "critical", label: "Critical" },
  { key: "major", label: "Major" },
  { key: "minor", label: "Minor" },
];
const TYPE_NAME = { fabrication: "Not in your CV", match: "Job match", clarity: "Clarity" };

// Older saved versions have no severity: invented facts count as critical, the rest as major.
function severityOf(p) {
  if (p.type === "fabrication") return "critical";
  return SEVERITIES.some((s) => s.key === p.severity) ? p.severity : "major";
}

function renderProblems(box, problems) {
  if (!problems.length) return;
  const d = el("div");
  d.append(el("h3", null, "Problems to fix"));

  // Summary line, e.g.  ● 2 critical  ● 1 major  ● 3 minor
  const counts = el("div", "sevcounts");
  SEVERITIES.forEach((s) => {
    const n = problems.filter((p) => severityOf(p) === s.key).length;
    if (n) counts.append(el("span", "sevcount " + s.key, `${n} ${s.label.toLowerCase()}`));
  });
  d.append(counts);

  // One colored row per problem, most serious first
  const ul = el("ul", "problems");
  const rank = { critical: 0, major: 1, minor: 2 };
  [...problems].sort((a, b) => rank[severityOf(a)] - rank[severityOf(b)]).forEach((p) => {
    const sev = severityOf(p);
    const li = el("li", "problem " + sev);
    const tags = el("div", "ptags");
    tags.append(el("span", "sev " + sev, SEVERITIES.find((s) => s.key === sev).label),
      el("span", "ptype", TYPE_NAME[p.type] || p.type));
    li.append(tags, el("span", null, p.text));
    ul.append(li);
  });
  d.append(ul);
  box.append(d);
}

function renderReview() {
  const r = cur.review;
  const box = $("rv");
  box.replaceChildren();
  if (!r) { box.append(el("p", "muted", "Reviewing your CV…")); return; }

  const badge = el("div", "badge " + (r.approved ? "ok" : "warn"));
  badge.append(el("strong", null, r.approved ? "Approved by the reviewer" : "Not ready yet"), el("span", "score", `${r.score}/100`));
  box.append(badge);
  if (cur.editedSinceReview) {
    box.append(el("p", "edited-note", "You edited the CV after this review. Select \"Re-check my edits\" to review the new text."));
  }
  if (r.summary) box.append(el("p", null, r.summary));

  renderProblems(box, r.problems);
  listBlock(box, "Strengths", r.strengths, (s) => el("li", null, s));
  listBlock(box, "Honest gaps. Add these only if they are true.", r.gaps, (s) => el("li", null, s));

  const bar = el("div", "bar");
  const roundsLeft = settings.maxFixRounds - (cur.fixRound || 0);
  if (!r.approved && r.problems.length) {
    if (roundsLeft > 0) {
      const fixBtn = el("button", "btn", `Fix these problems (${roundsLeft} left)`);
      fixBtn.id = "fix"; fixBtn.type = "button"; fixBtn.onclick = fix;
      bar.append(fixBtn);
    } else {
      box.append(el("p", "muted", "Automatic fixing is used up for this job. Edit the CV yourself, then re-check."));
    }
  }
  const re = el("button", "btn ghost", "Re-check my edits");
  re.id = "recheck"; re.type = "button"; re.onclick = recheck;
  bar.append(re);
  box.append(bar);
  box.append(el("p", "note", "This review is an AI opinion: a safety net, not a guarantee. You are the final approver. Read the CV yourself before you send it."));
}

// ── History ──
function snapshot() {
  const i = state.hist.findIndex((h) => h.id === cur.id);
  if (i > -1) state.hist[i] = cur; else state.hist.unshift(cur);
  saveVersion(cur); // saved to data/jobfit.json
  renderHist();
}

function renderHist() {
  const h = $("hist");
  h.replaceChildren();
  if (!state.hist.length) { h.append(el("p", "muted", "Each CV you tailor is saved here with its review result.")); return; }
  state.hist.forEach((it) => {
    const line = el("div", "hline");
    const b = el("button", "hrow"); b.type = "button";
    const t = el("span", "t");
    t.append(document.createTextNode(it.role || "Untitled role"), el("small", null, [it.company, it.date].filter(Boolean).join(" · ")));
    const ok = it.review?.approved;
    const pill = it.userApproved
      ? el("span", "pill you", "Approved by you")
      : el("span", "pill " + (ok ? "ok" : "warn"), it.review ? (ok ? "Reviewer: OK" : "Needs work") : "Not reviewed");
    b.append(t, el("span", "score", it.review ? `${it.review.score}/100` : "–"), pill);
    b.onclick = () => {
      cur = it;
      $("company").value = it.company || ""; $("role").value = it.role || ""; $("jd").value = it.jd || "";
      showError(""); showResult(); renderReview();
      $("result").scrollIntoView({ behavior: "smooth" });
    };
    const x = el("button", "x", "Remove"); x.type = "button";
    x.onclick = () => {
      if (x.dataset.sure !== "1") { x.dataset.sure = "1"; x.textContent = "Remove it?"; return; }
      state.hist = state.hist.filter((z) => z.id !== it.id);
      renderHist();
      callApi(`history/${it.id}`, null, "DELETE").catch((e) => showError("Could not remove it: " + e.message));
    };
    line.append(b, x);
    h.append(line);
  });
}

// ── Actions ──
async function start() {
  if (busy) return;
  showError("");
  const cv = $("cv").value.trim();
  const jd = $("jd").value.trim();
  if (cv.length < 100) { say("Paste your CV first. It looks too short."); $("cv").focus(); return; }
  if (jd.length < 100) { say("Paste the full job description first."); $("jd").focus(); return; }

  // Remember this CV as your base CV (but never save the example CV over your real one)
  if (!cv.startsWith("EXAMPLE CV (not real)")) saveCv(cv);
  cur = {
    id: String(Date.now()), date: new Date().toISOString().slice(0, 10),
    company: $("company").value.trim(), role: $("role").value.trim(),
    jd, orig: cv, cv: "", cvDoc: null, researchBrief: null, changes: [], keywords: [], review: null, fixRound: 0, usage: null, editedSinceReview: false,
  };
  // Research brief (only if "Use this research" is ticked). Its cost is added to this job once.
  const research = getResearchForTailoring();
  cur.researchBrief = research.text || null;
  if (research.usage) addCost(research.usage);

  lock(true); say(cur.researchBrief ? "Tailoring with your research brief, then reviewing… (about 30–60 seconds)" : "Tailoring and reviewing your CV… (about 30–60 seconds)");
  try {
    const r = await callApi("tailor", jobPayload());
    Object.assign(cur, { cv: r.cv, cvDoc: r.cvDoc, changes: r.changes, keywords: r.keywords, review: r.review, fixRound: r.fixRound, editedSinceReview: false, userApproved: false, approvedAt: null });
    addCost(r.usage);
    showResult(); renderReview(); snapshot(); say("");
    $("result").scrollIntoView({ behavior: "smooth" });
  } catch (e) { say(""); showError(e.message); }
  lock(false);
}

async function fix() {
  if (busy || !cur?.review) return;
  showError("");
  lock(true); say("Fixing the problems and reviewing again…");
  try {
    const r = await callApi("fix", { ...jobPayload(), problems: cur.review.problems, fixRound: cur.fixRound || 0, cvDoc: cur.cvDoc, tailoredCv: cur.cv });
    Object.assign(cur, { cv: r.cv, cvDoc: r.cvDoc, changes: r.changes, keywords: r.keywords, review: r.review, fixRound: r.fixRound, editedSinceReview: false, userApproved: false, approvedAt: null });
    addCost(r.usage);
    showResult(); renderReview(); snapshot(); say("");
  } catch (e) { say(""); showError(e.message); }
  lock(false);
}

async function recheck() {
  if (busy || !cur) return;
  showError("");
  if ((cur.cv || "").trim().length < 100) { say("The CV is too short to review."); return; }
  lock(true); say("Reviewing your edits…");
  const before = cur.review;
  cur.review = null; renderReview();
  try {
    const r = await callApi("review", { ...jobPayload(), cvDoc: cur.cvDoc, tailoredCv: cur.cv });
    cur.review = r.review;
    cur.editedSinceReview = false;
    addCost(r.usage);
    renderReview(); renderCost(); snapshot(); say("");
  } catch (e) { say(""); showError(e.message); cur.review = before; renderReview(); }
  lock(false);
}

// ── Copy and download (plain browser downloads, no special artifact API) ──
function fileName(ext) {
  const s = [cur?.company, cur?.role].filter(Boolean).join(" ")
    .replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "");
  return `CV-${s || "tailored"}.${ext}`;
}
function download(name, data, type) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = el("a"); a.href = url; a.download = name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function escapeHtml(s) {
  return String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
}
function needsApproval() {
  if (cur?.userApproved) return false;
  say("Approve the changes first: see \"What changed\" below the review.");
  $("diff").scrollIntoView({ behavior: "smooth" });
  return true;
}
$("dpdf").onclick = () => {
  if (!cur || needsApproval()) return;
  if (!cur.cvDoc) { say("This older version has no design yet. Tailor it again to get the PDF."); return; }
  // Suggested file name, e.g. "Ofir-Kaya-CV-Northwind-Apps"
  const who = (cur.cvDoc.name || "").replace(/[^\p{L}\p{N}]+/gu, "-");
  const title = fileName("pdf").replace(/^CV-/, `${who ? who + "-" : ""}CV-`).replace(/\.pdf$/, "");
  if (printCvAsPdf(cur.cvDoc, title)) say('In the print window, choose "Save as PDF" as the printer.');
  else showError("Your browser blocked the new tab. Allow pop-ups for localhost and try again.");
};
$("dtxt").onclick = () => needsApproval() || download(fileName("txt"), cur?.cv || "", "text/plain;charset=utf-8");
$("ddoc").onclick = () => {
  if (needsApproval()) return;
  // A simple HTML file that Word opens as a document.
  const html = '<html><head><meta charset="utf-8"></head><body style="font-family:Calibri,Arial,sans-serif;font-size:11pt">'
    + escapeHtml(cur?.cv || "").replace(/\n/g, "<br>") + "</body></html>";
  download(fileName("doc"), html, "application/msword");
};
$("copy").onclick = async () => {
  if (needsApproval()) return;
  try { await navigator.clipboard.writeText(cur?.cv || ""); say("Copied the CV text."); }
  catch { say("Copying is blocked in this browser. Use Download .txt instead."); }
};

// ── Cover letter ──
// Written from your ORIGINAL CV (never from the research). The server checks
// every statement about you against your CV and flags anything it can't find.
function renderLetter() {
  const cl = cur?.coverLetter;
  $("clGo").textContent = cl ? "Write it again" : "Write cover letter";
  $("clBody").hidden = !cl;
  const alerts = $("clAlerts");
  alerts.replaceChildren();
  if (!cl) return;
  if ($("clText").value !== cl.text) $("clText").value = cl.text;

  if (cl.flags?.length) {
    const box = el("div", "notice warn");
    box.append(el("strong", null, `Check ${cl.flags.length === 1 ? "this" : "these"} before you send:`));
    const ul = el("ul");
    cl.flags.forEach((f) => {
      const li = el("li");
      li.append(el("strong", null, f.kind === "number" ? `Number "${f.text}"` : `"${f.text}"`), " " + f.note);
      ul.append(li);
    });
    box.append(ul);
    alerts.append(box);
  } else {
    const box = el("div", "notice ok");
    box.append(el("strong", null, `All ${cl.claims || ""} statements about you were found in your CV.`.replace("All  ", "All ")));
    alerts.append(box);
  }
  if (cl.edited) alerts.append(el("p", "muted small", "You edited this letter. The checks above are for the version Claude wrote."));
}

$("clGo").onclick = async () => {
  if (!cur || busy) return;
  if (cur.coverLetter?.edited && !confirm("Write a new letter? Your edits to the current letter will be replaced.")) return;
  lock(true);
  $("clStatus").textContent = "Writing your cover letter… (about 15–30 seconds)";
  try {
    const r = await callApi("cover-letter", jobPayload());
    cur.coverLetter = { text: r.text, flags: r.flags, claims: r.claims, createdAt: new Date().toISOString(), edited: false };
    addCost(r.usage); renderCost();
    snapshot();
    renderLetter();
    $("clStatus").textContent = `Letter written (~${r.usage.costUsd.toFixed(3)}). Read it before you send it.`;
  } catch (e) {
    $("clStatus").textContent = "A short letter for this job that uses only facts from your CV. About 2–3 cents.";
    showError(e.message);
  } finally {
    lock(false);
  }
};

let letterTimer;
$("clText").oninput = () => {
  if (!cur?.coverLetter) return;
  cur.coverLetter.text = $("clText").value;
  if (!cur.coverLetter.edited) { cur.coverLetter.edited = true; renderLetter(); }
  clearTimeout(letterTimer);
  letterTimer = setTimeout(snapshot, 800); // save a moment after you stop typing
};

const letterFile = (ext) => fileName(ext).replace(/^CV-/, "Cover-Letter-");
$("clPdf").onclick = () => {
  const cl = cur?.coverLetter; if (!cl) return;
  const doc = cur.cvDoc || { name: "" };
  const who = (doc.name || "").replace(/[^\p{L}\p{N}]+/gu, "-");
  const title = (who ? who + "-" : "") + letterFile("pdf").replace(/\.pdf$/, "");
  if (printLetterAsPdf(doc, cl.text, title)) say('In the print window, choose "Save as PDF" as the printer.');
  else showError("Your browser blocked the new tab. Allow pop-ups for localhost and try again.");
};
$("clCopy").onclick = async () => {
  try { await navigator.clipboard.writeText(cur?.coverLetter?.text || ""); say("Copied the cover letter."); }
  catch { say("Copying is blocked in this browser. Use Word instead."); }
};
$("clDoc").onclick = () => {
  const text = cur?.coverLetter?.text; if (!text) return;
  const html = '<html><head><meta charset="utf-8"></head><body style="font-family:Calibri,Arial,sans-serif;font-size:11pt;line-height:1.5">'
    + escapeHtml(text).split(/\n{2,}/).map((p) => "<p>" + p.replace(/\n/g, "<br>") + "</p>").join("") + "</body></html>";
  download(letterFile("doc"), html, "application/msword");
};

// ── Inputs ──
// Upload a CV file. Text files are read here in the page.
// PDF and Word files go to our server, which sends back the text.
const MAX_UPLOAD_MB = 5;
$("cvfile").onchange = function () {
  const f = this.files?.[0]; if (!f) return;
  this.value = ""; // so choosing the same file again still works
  if (f.size > MAX_UPLOAD_MB * 1024 * 1024) { showError(`This file is too big (max ${MAX_UPLOAD_MB} MB).`); return; }

  const r = new FileReader();
  if (/\.(txt|md)$/i.test(f.name) || f.type === "text/plain") {
    r.onload = () => {
      $("cv").value = String(r.result || "");
      state.cvFile = { name: f.name, edited: false }; renderCvFile();
      saveCv($("cv").value); say("Your CV was loaded.");
    };
    r.readAsText(f);
    return;
  }

  const isPdf = /\.pdf$/i.test(f.name);
  say(isPdf ? "Reading your PDF with Claude (about 1–2 cents)…" : "Reading your Word file…");
  $("cvfile").disabled = true;
  r.onload = async () => {
    try {
      const data = String(r.result).split(",")[1] || ""; // "data:...;base64,XXXX" → "XXXX"
      const out = await callApi("cv/import", { fileName: f.name, data });
      $("cv").value = out.text;
      state.cvFile = { name: f.name, edited: false }; renderCvFile();
      await saveCv(out.text);
      const cost = out.usage ? ` Cost: ~${out.usage.costUsd.toFixed(3)}.` : "";
      say(`Your CV was read from ${f.name}. Please check the text below is complete and correct.${cost}`);
    } catch (e) {
      say(""); showError(e.message);
    } finally {
      $("cvfile").disabled = false;
    }
  };
  r.readAsDataURL(f);
};
// Show which file your CV came from, next to the upload button.
function renderCvFile() {
  const span = $("cvFileName");
  span.textContent = "";
  if (!state.cvFile?.name) { span.textContent = "PDF, Word (.docx) or .txt, or paste below"; return; }
  span.append(el("span", "file-ok", "✓ " + state.cvFile.name));
  if (state.cvFile.edited) span.append(" (you edited the text since)");
}

let typingTimer;
// Save your CV a moment after you stop typing (not on every key)
$("cv").oninput = () => {
  if (state.cvFile && !state.cvFile.edited) { state.cvFile.edited = true; renderCvFile(); }
  clearTimeout(typingTimer);
  typingTimer = setTimeout(() => { if (!$("cv").value.startsWith("EXAMPLE CV (not real)")) saveCv($("cv").value); }, 800);
};
// "Get job details": read the job title, company and description from the job link.
$("jobGet").onclick = async () => {
  if (busy) return;
  const url = $("jobUrl").value.trim();
  if (!url) { say("Paste the link to the job first."); $("jobUrl").focus(); return; }
  $("jobGet").disabled = true;
  say("Reading the job page…");
  try {
    const r = await callApi("job/from-link", { url });
    // Don't silently overwrite something you typed yourself.
    const typed = $("jd").value.trim();
    if (typed && typed !== r.description && !confirm("Replace the job title, company and description you already have with the ones from this link?")) {
      say("Kept your own job details."); return;
    }
    $("role").value = r.jobTitle || $("role").value;
    $("company").value = r.company || $("company").value;
    $("jd").value = r.description;
    $("jobUrl").value = r.url;
    $("company").dispatchEvent(new Event("input")); // lets the research panel find saved research
    const how = r.source === "job-card" ? "read directly from the page (free)" : `read by Claude (~${r.usage.costUsd.toFixed(3)})`;
    const dropped = r.droppedLines ? ` ${r.droppedLines} line(s) were left out because they were not on the page.` : "";
    say(`Job details filled in: ${how}.${dropped} Please check them.`);
  } catch (e) {
    say(""); showError(e.message);
  } finally {
    $("jobGet").disabled = false;
  }
};

$("go").onclick = start;
$("ex").onclick = () => {
  $("cv").value = ["EXAMPLE CV (not real)", "Dana Levi", "Tel Aviv | dana.example@mail.com", "", "SUMMARY", "Junior web developer with two years of experience building websites for small businesses.", "", "EXPERIENCE", "Web Developer, Studio Pixel (2023-2025)", "- Built 12 responsive websites with HTML, CSS and JavaScript.", "- Moved a client shop from WordPress to a custom React front end.", "- Worked with designers in Figma and fixed accessibility issues.", "", "Customer Support, ShopNow (2021-2023)", "- Answered 40 customer chats per day and wrote the team help articles.", "", "EDUCATION", "B.Sc. Information Systems, 2021", "", "SKILLS", "HTML, CSS, JavaScript, React, Git, Figma, English, Hebrew"].join("\n");
  $("cvFileName").textContent = "Example CV (not saved)";
  $("company").value = "Northwind Apps (example)";
  $("role").value = "Frontend Developer";
  $("jd").value = ["Northwind Apps is hiring a Frontend Developer for our product team.", "", "You will build and maintain our customer web app in React and TypeScript, work closely with designers, and care about accessibility and performance.", "", "Requirements:", "- 2+ years of experience with React", "- Strong JavaScript, HTML and CSS", "- Experience working from Figma designs", "- Familiarity with Git and code review", "- Nice to have: TypeScript, automated testing, REST APIs"].join("\n");
  say("Example loaded. Select Tailor my CV.");
};

// ── Start up ──
initResearch({
  say,
  showError,
  // While the agent researches, block tailoring (and the other way round).
  onBusy: (on) => { busy = on; ["go", "ex", "fix", "recheck", "clGo"].forEach((id) => { if ($(id)) $(id).disabled = on; }); },
});
load()
  .then(() => { $("cv").value = state.cv; renderCvFile(); renderHist(); })
  .catch((e) => { showError("Could not load your saved data: " + e.message); renderHist(); });
callApi("status")
  .then((s) => {
    settings = s;
    if (!s.hasApiKey) showError("No API key found on the server. Copy .env.example to .env, add your ANTHROPIC_API_KEY, and restart with npm start.");
  })
  .catch((e) => showError(e.message));
