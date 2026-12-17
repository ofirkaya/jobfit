// ─────────────────────────────────────────────────────────────
// Fills the design template (css/cv-template.css) with a CV document.
//   renderCvPage(doc, { editable, onEdit })  → a page element for the preview
//   printCvAsPdf(doc, fileTitle)              → opens the browser's "Save as PDF"
//   renderLetterPage(doc, text) / printLetterAsPdf(doc, text, fileTitle)
//                                              → the cover letter with the same header
// Text is always set with textContent, so CV text can never inject HTML.
// ─────────────────────────────────────────────────────────────

import { normalizeCvDoc } from "/shared/cvDocument.js";

// Small icons for the contact lines (simple SVG shapes)
const ICONS = {
  phone: "M3.6 1.2h2.6l1.3 3.2-1.6 1.1a8.6 8.6 0 0 0 4.6 4.6l1.1-1.6 3.2 1.3v2.6c0 .7-.6 1.3-1.3 1.3C6.9 13.7 2.3 9.1 2.3 2.5c0-.7.6-1.3 1.3-1.3z",
  email: "M1 3h14v10H1V3zm1.6 1.2L8 8.3l5.4-4.1H2.6zM2.2 5.6v6.2h11.6V5.6L8 10 2.2 5.6z",
  linkedin: "M1 1h14v14H1V1zm3 5.5v6h2v-6H4zm1-3.2a1.1 1.1 0 1 0 0 2.2 1.1 1.1 0 0 0 0-2.2zM7.5 6.5v6h2V9.4c0-.9.4-1.4 1.1-1.4.7 0 1 .5 1 1.4v3.1h2V9c0-1.8-1-2.7-2.3-2.7-.9 0-1.5.4-1.8.9v-.7h-2z",
  website: "M8 1a7 7 0 1 0 0 14A7 7 0 0 0 8 1zm4.9 6.2h-2.2a11 11 0 0 0-.8-3.9 5.6 5.6 0 0 1 3 3.9zM8 2.5c.6.8 1.1 2.4 1.2 4.7H6.8C6.9 4.9 7.4 3.3 8 2.5zm-1.9.8a11 11 0 0 0-.8 3.9H3.1a5.6 5.6 0 0 1 3-3.9zM3.1 8.8h2.2c.1 1.5.4 2.9.8 3.9a5.6 5.6 0 0 1-3-3.9zM8 13.5c-.6-.8-1.1-2.4-1.2-4.7h2.4c-.1 2.3-.6 3.9-1.2 4.7zm1.9-.8c.4-1 .7-2.4.8-3.9h2.2a5.6 5.6 0 0 1-3 3.9z",
  location: "M8 1a5 5 0 0 0-5 5c0 3.8 5 9 5 9s5-5.2 5-9a5 5 0 0 0-5-5zm0 7a2 2 0 1 1 0-4 2 2 0 0 1 0 4z",
};
ICONS.other = ICONS.website;

function icon(type) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", ICONS[type] || ICONS.other);
  svg.append(path);
  return svg;
}

/**
 * Build one CV page.
 * editable: true → every text can be clicked and edited (in the app preview).
 * onEdit(path, newText): called when you change a text, e.g. path "experience.0.bullets.2".
 */
export function renderCvPage(rawDoc, { editable = false, onEdit } = {}) {
  const doc = normalizeCvDoc(rawDoc);

  // Create an element with a class and (optional) editable text bound to a path in the document.
  function el(tag, cls, text, path) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    if (path) {
      e.dataset.path = path;
      if (editable) {
        e.contentEditable = "plaintext-only"; // no pasted fonts or colors, only text
        e.spellcheck = true;
        e.addEventListener("input", () => onEdit?.(path, e.innerText.trim()));
      }
    }
    return e;
  }
  function section(title) {
    const s = el("section", "cv-section");
    s.append(el("h2", "cv-h", title));
    return s;
  }

  const page = el("article", "cv-page" + (editable ? " editable" : ""));

  // ── Header ──
  const head = el("header", "cv-head");
  const who = el("div");
  who.append(el("h1", "cv-name", doc.name, "name"), el("p", "cv-headline", doc.headline, "headline"));
  const contact = el("ul", "cv-contact");
  doc.contact.forEach((c, i) => {
    const li = el("li");
    li.append(icon(c.type), el("span", null, c.text, `contact.${i}.text`));
    contact.append(li);
  });
  head.append(who, contact);

  // ── Left column: education, skills, languages ──
  const left = el("div", "cv-left");
  if (doc.education.length) {
    const s = section("Education");
    doc.education.forEach((e, i) => {
      const box = el("div", "cv-edu");
      box.append(el("div", "cv-edu-title", e.title, `education.${i}.title`));
      e.lines.forEach((line, j) => box.append(el("span", "cv-edu-line", line, `education.${i}.lines.${j}`)));
      s.append(box);
    });
    left.append(s);
  }
  if (doc.skills.length) {
    const s = section("Skills");
    doc.skills.forEach((g, i) => {
      const box = el("div", "cv-skill");
      if (g.group) box.append(el("div", "cv-skill-group", g.group, `skills.${i}.group`));
      box.append(el("div", "cv-skill-items", g.items, `skills.${i}.items`));
      s.append(box);
    });
    left.append(s);
  }
  if (doc.languages.length) {
    const s = section("Languages");
    doc.languages.forEach((l, i) => s.append(el("span", "cv-lang", l, `languages.${i}`)));
    left.append(s);
  }

  // ── Right column: summary, work experience, extra sections ──
  const right = el("div", "cv-right");
  if (doc.summary) {
    const s = section("Summary");
    s.append(el("p", "cv-summary", doc.summary, "summary"));
    right.append(s);
  }
  if (doc.experience.length) {
    const s = section("Work experience");
    doc.experience.forEach((job, i) => s.append(entry(job.title, [job.org, job.dates], job.bullets, `experience.${i}`, ["org", "dates"])));
    right.append(s);
  }
  doc.extraSections.forEach((sec, k) => {
    const s = section(sec.heading);
    sec.entries.forEach((e, i) => s.append(entry(e.title, [e.subtitle], e.bullets, `extraSections.${k}.entries.${i}`, ["subtitle"])));
    right.append(s);
  });

  // One job (or project): bold title, "org | dates" line, bullets
  function entry(title, metaParts, bullets, base, metaKeys) {
    const box = el("div", "cv-job");
    box.append(el("div", "cv-job-title", title, `${base}.title`));
    const meta = el("div", "cv-job-meta");
    metaParts.forEach((text, i) => {
      if (!text) return;
      if (meta.childNodes.length) meta.append(" | ");
      meta.append(el("span", null, text, `${base}.${metaKeys[i]}`));
    });
    if (meta.childNodes.length) box.append(meta);
    if (bullets.length) {
      const ul = el("ul", "cv-bullets");
      bullets.forEach((b, j) => ul.append(el("li", null, b, `${base}.bullets.${j}`)));
      box.append(ul);
    }
    return box;
  }

  const body = el("div", "cv-body");
  body.append(left, right);
  page.append(head, body);
  return page;
}

// One A4 page is 1123px tall. If the CV is a little longer, shrink it to fit one page,
// but never below 85% (a much longer CV goes onto a second page instead of becoming tiny).
export const A4_HEIGHT = 1123;
export function fitToOnePage(page) {
  if (!page) return 1;
  page.style.zoom = "";
  const height = page.scrollHeight;
  const scale = height > A4_HEIGHT ? Math.max(0.85, A4_HEIGHT / height) : 1;
  if (scale < 1) page.style.zoom = String(scale);
  return scale;
}

/** A page for old versions that only have plain text (saved before the template existed). */
export function renderPlainPage(text) {
  const page = document.createElement("article");
  page.className = "cv-page";
  const pre = document.createElement("pre");
  pre.className = "cv-plain";
  pre.textContent = text || "";
  page.append(pre);
  return page;
}

/** Change one value inside the document by its path, e.g. "experience.0.bullets.2". */
export function setByPath(doc, path, value) {
  const keys = path.split(".");
  let target = doc;
  for (const k of keys.slice(0, -1)) {
    if (target == null) return;
    target = target[k];
  }
  if (target != null) target[keys.at(-1)] = value;
}

/**
 * Open the CV alone in a new tab and show the print window.
 * In the print window choose "Save as PDF". fileTitle becomes the suggested file name.
 */
export function printCvAsPdf(rawDoc, fileTitle) {
  return printPage(() => renderCvPage(rawDoc), fileTitle);
}

/**
 * A cover letter page: the same header as your CV (name, headline, contact),
 * then today's date and the letter.
 */
export function renderLetterPage(rawDoc, text) {
  const doc = normalizeCvDoc(rawDoc);
  const page = renderCvPage({ name: doc.name, headline: doc.headline, contact: doc.contact });
  page.querySelector(".cv-head")?.nextElementSibling?.remove(); // keep only the header
  page.classList.add("cl-page");
  const body = document.createElement("div");
  body.className = "cl-body";
  const date = document.createElement("p");
  date.className = "cl-date";
  date.textContent = new Date().toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
  const letter = document.createElement("div");
  letter.className = "cl-text";
  letter.textContent = text || ""; // textContent: the letter can never inject HTML
  body.append(date, letter);
  page.append(body);
  return page;
}

export function printLetterAsPdf(rawDoc, text, fileTitle) {
  return printPage(() => renderLetterPage(rawDoc, text), fileTitle);
}

// Open one page alone in a new tab and show the print window.
function printPage(buildPage, fileTitle) {
  const win = window.open("", "_blank");
  if (!win) return false; // pop-up blocked
  const d = win.document;
  d.open();
  d.write(`<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title></title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Montserrat:wght@400;600;700&display=swap">
<link rel="stylesheet" href="${location.origin}/css/cv-template.css">
<style>body{margin:0;background:#fff}</style></head><body></body></html>`);
  d.close();
  d.title = fileTitle; // the browser suggests this as the PDF file name
  d.body.append(d.importNode(buildPage(), true));

  // Wait for both stylesheets and the font, then open the print window.
  // (At most 4 seconds, so it still works offline, just with a fallback font.)
  const loaded = [...d.querySelectorAll("link")].map((l) =>
    l.sheet ? Promise.resolve() : new Promise((done) => { l.onload = done; l.onerror = done; }));
  const timeout = new Promise((done) => setTimeout(done, 4000));
  Promise.race([Promise.all(loaded).then(() => d.fonts.ready), timeout]).then(() => {
    fitToOnePage(d.querySelector(".cv-page"));
    win.focus();
    win.print();
  });
  return true;
}
