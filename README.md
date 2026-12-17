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

## Cover letter (optional)

After tailoring, select **Write cover letter** (about 2 cents). The letter:

- uses only facts from your original CV. For each statement about you, Claude must quote the CV line behind it, and the app checks the quote really is in your CV;
- flags any number that is not in your CV, the job post or the research;
- uses the research brief only to explain why this company, never as a fact about you.

Anything flagged is shown in yellow. You can edit the letter, then download it as a PDF in your CV design (same header), copy it, or open it in Word. It is saved with the job in your history.

## Uploading your CV

You can paste your CV as text or upload a file:

- **Word (.docx):** read on your computer. Free.
- **PDF:** sent to Claude, which copies the text out in the right reading order, even for two-column designs and scanned PDFs. About 1 cent, once per upload.
- **Old Word (.doc):** not supported. Open it in Word and save it as .docx or PDF.
- Maximum file size: 5 MB (`maxUploadBytes` in `src/config.js`).

After uploading, the file name is shown next to the button. Check the text in the box: it becomes your saved base CV.

## Job details from a link

Paste a job link (LinkedIn or any job site) and select **Get job details**. The job title, company and full description are filled in for you.

- Many job sites include a standard "job card" in the page. The app reads it directly: exact and free.
- Otherwise Claude copies the job out of the page (about 2–3 cents), and the app checks that every line really appears on the page. Lines that don't are dropped, so nothing is invented.
- LinkedIn links from search or your feed (`?currentJobId=…`) are changed to the public job page.
- If a site needs you to log in or blocks the app, you get a message to paste the description instead.

## Your data

Your base CV and every tailored version (company, role, date, tailored CV, review score, approved or not) are saved in `data/jobfit.json` on your computer. Nothing is lost when you close the browser. The `data/` folder is never uploaded to GitHub. To back up your history, copy that file.

## Company research (optional)

Before tailoring, select **Research the company**. A research agent searches the web by itself and writes a short brief: what the company does, size and industry, culture, tech stack, role keywords, recent news and what the role usually needs.

- **Limits** (in `src/config.js`): at most 10 web searches, 5 pages read and 3 minutes per run.
- **Sources are checked by code:** a fact is kept only if it points to a page the agent really saw. "No public information found" is a normal answer; the agent never guesses.
- **Unclear company** (two companies with the same name): the agent stops and asks. Add the company website, then research again.
- **Job link:** if given, the agent tries to read it. If it cannot (for example LinkedIn needs a login), the app asks you to paste the description.
- **Editable:** correct the brief before tailoring. It only guides what to emphasize. It never adds anything to your CV; tools the company uses that your CV does not show become "honest gaps".
- **Saved per company:** applying to another role at the same company reuses it for free. **Research again** runs a fresh (paid) search.
- Web page content is treated as data, never as instructions.

## Your CV design and PDF

Tailored CVs are placed into a fixed design template (`public/css/cv-template.css`), copied from the owner's own CV: grey header, two columns, Montserrat font. Only the words change, never the design.

- The preview in the app shows the CV in that design. Click any text to edit it.
- **Download PDF** opens the print window: choose **Save as PDF**. The CV is fitted to one A4 page (shrunk up to 15% if it is slightly too long).
- Copy, .txt and Word give the plain text only.

## What changed (you approve last)

After tailoring, the **What changed** panel shows your original CV next to the tailored one:

- Lines that were reworded are marked. Words that are not in your original CV are highlighted, and **numbers** that are not in your CV get a stronger highlight, because an invented number is the most serious mistake.
- **Next highlight** jumps to each highlighted word or number in turn.
- Lines from your original CV that were left out are shown crossed out on the left.
- The PDF, copy and download buttons stay locked until you click **I approve these changes**. Editing the CV afterwards removes your approval, so you approve the final text.

## Cost

Using the API costs money. Each "Tailor my CV" makes 2 Claude calls (tailor + review), about 2–5 cents with the default model. **Research costs extra:** web search is $10 per 1,000 searches (1 cent each) plus the tokens for reading results, usually 10–30 cents per research. Reading a web page has no extra charge beyond tokens. The terminal logs every call's tokens and estimated cost, and the app shows a running total per job. Change the model and limits in `src/config.js`.

## Project structure

```
src/
  server.js            starts the web server
  config.js            model, limits, prices: all settings in one place
  routes/api.js        URLs the browser calls
  lib/claude.js        the only file that talks to Claude (logging, friendly errors)
  workflow/            FIXED WORKFLOW: tailor → review → fix (not an agent)
  import/              reads uploaded CV files (Word, PDF) and job pages from a link
  research/            RESEARCH AGENT: searches the web by itself, within hard limits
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
