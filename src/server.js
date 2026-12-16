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

// Uploaded CV files arrive as base64 text, so that one address may send more (a 5 MB file ≈ 7 MB of text).
app.use("/api/cv/import", express.json({ limit: "8mb" }));
app.use(express.json({ limit: "2mb" })); // read JSON bodies (CVs can be long)
app.use(express.static(path.join(here, "..", "public"))); // the web page
app.use("/shared", express.static(path.join(here, "shared"))); // code shared by server and page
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
    return res.status(413).json({ error: "What you sent is too large. CV files can be at most 5 MB." });
  }
  console.error("[server] unexpected error:", err);
  res.status(500).json({ error: "Something unexpected went wrong. See the terminal for details." });
});

// Listen only on this computer (127.0.0.1), not on your network.
// (Express 5 passes a start-up error, like "port already in use", to this callback.)
app.listen(config.port, "127.0.0.1", (error) => {
  if (error) {
    if (error.code === "EADDRINUSE") {
      console.error(`\n✖ Port ${config.port} is already in use. JobFit (or another app) is probably already running.`);
      console.error("  Close the other terminal window running it, or set a different PORT in .env.\n");
    } else {
      console.error("\n✖ Could not start the server:", error.message, "\n");
    }
    process.exit(1);
  }
  console.log(`\nJobFit is running → http://localhost:${config.port}`);
  console.log(`Model: ${config.model}`);
  if (!process.env.ANTHROPIC_API_KEY) {
    console.log("⚠  No ANTHROPIC_API_KEY found. Copy .env.example to .env and add your key.");
  }
  console.log("Press Ctrl+C to stop.\n");
});
