// ─────────────────────────────────────────────────────────────
// JobFit server. Start it with:  npm start
// Then open http://localhost:3000
// ─────────────────────────────────────────────────────────────

import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { config } from "./config.js";
import { api } from "./routes/api.js";
import { FriendlyError } from "./lib/claude.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const app = express();

app.use(express.json({ limit: "2mb" })); // read JSON bodies (CVs can be long)
app.use(express.static(path.join(here, "..", "public"))); // the web page
app.use("/api", api);

// Unknown /api/... URL
app.use("/api", (req, res) => res.status(404).json({ error: "Unknown API address." }));

// Error handler: every error ends up here and becomes { error: "friendly message" }.
// (Express 5 sends errors from async routes here automatically.)
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err instanceof FriendlyError) {
    return res.status(err.status).json({ error: err.message });
  }
  if (err.type === "entity.too.large") {
    return res.status(413).json({ error: "The text you sent is too large." });
  }
  console.error("[server] unexpected error:", err);
  res.status(500).json({ error: "Something unexpected went wrong. See the terminal for details." });
});

// Listen only on this computer (127.0.0.1), not on your network.
app.listen(config.port, "127.0.0.1", () => {
  console.log(`\nJobFit is running → http://localhost:${config.port}`);
  console.log(`Model: ${config.model}`);
  if (!process.env.ANTHROPIC_API_KEY) {
    console.log("⚠  No ANTHROPIC_API_KEY found. Copy .env.example to .env and add your key.");
  }
  console.log("Press Ctrl+C to stop.\n");
});
