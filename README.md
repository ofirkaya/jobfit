# JobFit

A personal app that tailors your CV to each job you apply to, using **only facts from your real CV**.

- A **fixed workflow** rewrites your CV for the job, then a strict reviewer scores it (0–100), flags anything invented and lists honest gaps.
- An optional **research agent** looks up the company and the role on the web, so the tailoring knows what to emphasize. Research never becomes content in your CV.

Runs locally at http://localhost:3000.

## Setup

You need **Node.js 22.9 or newer** (`node --version`).

1. **Get an API key.** Go to https://console.anthropic.com (this is separate from a claude.ai subscription), add some credit (e.g. $5), then **API keys → Create key**.
2. **Save the key.** Copy `.env.example` to `.env` and paste your key after `ANTHROPIC_API_KEY=`. The `.env` file is in `.gitignore`, so it never goes to GitHub. Never paste the key anywhere else.
3. **Install and run:**
   ```
   npm install
   npm start
   ```
4. Open http://localhost:3000

`npm test` runs free tests (no API calls).

## Your data

Your base CV and every tailored version (company, role, date, tailored CV, review score, approved or not) are saved in `data/jobfit.json` on your computer. Nothing is lost when you close the browser. The `data/` folder is never uploaded to GitHub. To back up your history, copy that file.

## Your CV design and PDF

Tailored CVs are placed into a fixed design template (`public/css/cv-template.css`), copied from the owner's own CV: grey header, two columns, Montserrat font. Only the words change, never the design.

- The preview in the app shows the CV in that design. Click any text to edit it.
- **Download PDF** opens the print window: choose **Save as PDF**. The CV is fitted to one A4 page (shrunk up to 15% if it is slightly too long).
- Copy, .txt and Word give the plain text only.

## Cost

Using the API costs money. Each "Tailor my CV" makes 2 Claude calls (tailor + review), roughly a few cents with the default model. **Web searches (research agent) cost extra**, on top of tokens. The terminal logs every call's tokens and estimated cost, and the app shows a running total per job. Change the model and limits in `src/config.js`.

## Project structure

```
src/
  server.js            starts the web server
  config.js            model, limits, prices: all settings in one place
  routes/api.js        URLs the browser calls
  lib/claude.js        the only file that talks to Claude (logging, friendly errors)
  workflow/            FIXED WORKFLOW: tailor → review → fix (not an agent)
  storage/store.js     saves your CV and history to data/jobfit.json
  shared/cvDocument.js the CV split into parts; used by both server and page
public/                the web page (HTML, CSS, JS) and the CV design template
tests/                 free automated tests
data/                  your personal data (never committed)
docs/prototype/        the original single-page prototype
```

## Branches

| Branch | Purpose |
|---|---|
| `main` | Stable, working versions only |
| `dev` | Integration branch: finished features are merged here first |
| `feature/*` | One branch per feature, opened from `dev` and merged back into `dev` |
