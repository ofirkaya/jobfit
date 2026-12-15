// ─────────────────────────────────────────────────────────────
// The CV "document": your CV split into parts, so it can be placed
// into the design template (header, summary, jobs, education, skills...).
//
// This file is SHARED: the server uses it, and the browser loads it
// from /shared/cvDocument.js. Plain functions only, no Node or browser APIs.
//
// Shape:
// {
//   name: "OFIR KAYA",
//   headline: "TECHNICAL PRODUCT MANAGER",
//   contact: [ { type: "phone" | "email" | "linkedin" | "website" | "location" | "other", text } ],
//   summary: "…",
//   experience: [ { title, org, dates, bullets: ["…"] } ],
//   education:  [ { title, lines: ["College of Management", "November 2023 - 2026 | GPA: 87"] } ],
//   skills:     [ { group: "PRODUCT MANAGEMENT", items: "Product Discovery, …" } ],
//   languages:  ["Hebrew – Native", "English – Fluent"],
//   extraSections: [ { heading, entries: [ { title, subtitle, bullets: [] } ] } ]   // optional, e.g. Projects
// }
// ─────────────────────────────────────────────────────────────

export const CONTACT_TYPES = ["phone", "email", "linkedin", "website", "location", "other"];

const str = (v) => (v == null ? "" : String(v)).trim();
const strList = (v) => (Array.isArray(v) ? v.map(str).filter(Boolean) : []);
const objList = (v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === "object") : []);

/** Make any input safe to use: every field exists and has the right type. */
export function normalizeCvDoc(raw) {
  const d = raw && typeof raw === "object" ? raw : {};
  return {
    name: str(d.name),
    headline: str(d.headline),
    contact: objList(d.contact)
      .map((c) => ({ type: CONTACT_TYPES.includes(c.type) ? c.type : "other", text: str(c.text) }))
      .filter((c) => c.text),
    summary: str(d.summary),
    experience: objList(d.experience).map((e) => ({
      title: str(e.title), org: str(e.org), dates: str(e.dates), bullets: strList(e.bullets),
    })),
    education: objList(d.education).map((e) => ({ title: str(e.title), lines: strList(e.lines) })),
    skills: objList(d.skills).map((s) => ({ group: str(s.group), items: str(s.items) })).filter((s) => s.group || s.items),
    languages: strList(d.languages),
    extraSections: objList(d.extraSections).map((s) => ({
      heading: str(s.heading),
      entries: objList(s.entries).map((e) => ({ title: str(e.title), subtitle: str(e.subtitle), bullets: strList(e.bullets) })),
    })).filter((s) => s.heading && s.entries.length),
  };
}

/** Plain-text version of the CV: used for the reviewer, Copy and Download .txt. */
export function cvDocToText(raw) {
  const d = normalizeCvDoc(raw);
  const out = [];
  const section = (title) => out.push("", title.toUpperCase());

  if (d.name) out.push(d.name);
  if (d.headline) out.push(d.headline);
  if (d.contact.length) out.push(d.contact.map((c) => c.text).join(" | "));

  if (d.summary) { section("Summary"); out.push(d.summary); }

  if (d.experience.length) {
    section("Work experience");
    d.experience.forEach((e, i) => {
      if (i) out.push("");
      out.push(e.title, [e.org, e.dates].filter(Boolean).join(" | "));
      e.bullets.forEach((b) => out.push(`- ${b}`));
    });
  }

  d.extraSections.forEach((s) => {
    section(s.heading);
    s.entries.forEach((e, i) => {
      if (i) out.push("");
      out.push(e.title);
      if (e.subtitle) out.push(e.subtitle);
      e.bullets.forEach((b) => out.push(`- ${b}`));
    });
  });

  if (d.education.length) {
    section("Education");
    d.education.forEach((e) => { out.push(e.title, ...e.lines); });
  }

  if (d.skills.length) {
    section("Skills");
    d.skills.forEach((s) => out.push(s.group ? `${s.group}: ${s.items}` : s.items));
  }

  if (d.languages.length) { section("Languages"); out.push(...d.languages); }

  return out.join("\n").trim();
}
