// ─────────────────────────────────────────────────────────────
// Saves your data in ONE JSON file on your computer:  data/jobfit.json
// (the data/ folder is in .gitignore, so it never goes to GitHub)
//
// File shape:
// {
//   "baseCv":   "your CV text",
//   "baseCvFile": { name, edited }   the file your CV was uploaded from (or null)
//   "history":  [ { id, date, company, role, jd, orig, cv, changes, keywords,
//                   review, fixRound, usage, researchBrief }, ... ]   newest first
//   "research": { "<company>": { company, createdAt, sections, sources, briefText, ... } }
// }
// ─────────────────────────────────────────────────────────────

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
// You can point to another file with JOBFIT_DATA_FILE (used for testing, so tests never touch your real data).
const DEFAULT_FILE = process.env.JOBFIT_DATA_FILE || path.join(here, "..", "..", "data", "jobfit.json");
const MAX_HISTORY = 500;

const EMPTY = () => ({ baseCv: "", history: [], research: {} });

// "Acme Inc." and " acme   inc " are the same company key.
export function companyKey(name) {
  return String(name || "").trim().toLowerCase().replace(/\s+/g, " ");
}

export function createStore(file = DEFAULT_FILE) {
  // All writes go through this chain, one after another, so two saves can never mix.
  let queue = Promise.resolve();

  async function read() {
    try {
      const data = JSON.parse(await fs.readFile(file, "utf8"));
      return { ...EMPTY(), ...data };
    } catch (err) {
      if (err.code === "ENOENT") return EMPTY(); // first run: no file yet
      // The file exists but is broken: keep a copy so nothing is lost, then start fresh.
      const backup = `${file}.broken-${Date.now()}`;
      await fs.copyFile(file, backup).catch(() => {});
      console.error(`[store] ${file} could not be read. A copy was saved as ${backup}.`);
      return EMPTY();
    }
  }

  async function write(data) {
    await fs.mkdir(path.dirname(file), { recursive: true });
    // Write to a temporary file first, then swap it in. If the app crashes mid-write,
    // the old file is still complete.
    const tmp = `${file}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(data, null, 2), "utf8");
    try {
      await fs.rename(tmp, file);
    } catch {
      // On Windows, OneDrive or antivirus can briefly lock the file. Fall back to a direct write.
      await fs.writeFile(file, JSON.stringify(data, null, 2), "utf8");
      await fs.rm(tmp, { force: true });
    }
  }

  // Run "change" on the data and save the result. Returns what change() returns.
  function update(change) {
    const run = queue.then(async () => {
      const data = await read();
      const result = await change(data);
      await write(data);
      return result;
    });
    queue = run.catch(() => {}); // a failed save must not block later saves
    return run;
  }

  return {
    read,

    saveBaseCv: (cv, file) => update((d) => {
      d.baseCv = cv;
      if (file !== undefined) d.baseCvFile = file; // undefined = keep the file name as it is
    }),

    // Add a new version or replace the one with the same id. Newest first.
    saveVersion: (version) =>
      update((d) => {
        const i = d.history.findIndex((h) => h.id === version.id);
        if (i > -1) d.history[i] = version;
        else d.history.unshift(version);
        d.history = d.history.slice(0, MAX_HISTORY);
      }),

    deleteVersion: (id) =>
      update((d) => {
        const before = d.history.length;
        d.history = d.history.filter((h) => h.id !== id);
        return before !== d.history.length;
      }),

    // ── Saved research, one per company (so another role at the same company can reuse it) ──
    getResearch: async (company) => (await read()).research[companyKey(company)] || null,

    saveResearch: (research) =>
      update((d) => { d.research[companyKey(research.company)] = research; }),

    // Save your edits to the brief text. Returns false if there is no saved research.
    updateResearchText: (company, briefText) =>
      update((d) => {
        const r = d.research[companyKey(company)];
        if (!r) return false;
        r.briefText = briefText;
        r.editedAt = new Date().toISOString();
        return true;
      }),

    // One-time move of old browser data into the file. Only adds versions we don't have yet.
    importFromBrowser: ({ cv, hist }) =>
      update((d) => {
        if (!d.baseCv && cv) d.baseCv = cv;
        const known = new Set(d.history.map((h) => h.id));
        const fresh = (Array.isArray(hist) ? hist : []).filter((h) => h && h.id && !known.has(h.id));
        d.history = [...d.history, ...fresh]
          .sort((a, b) => String(b.id).localeCompare(String(a.id), undefined, { numeric: true }))
          .slice(0, MAX_HISTORY);
        return fresh.length;
      }),
  };
}

// The store the app uses.
export const store = createStore();
