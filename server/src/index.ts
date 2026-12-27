import cors from "cors";
import express, { type NextFunction, type Request, type Response } from "express";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { config } from "./config.js";
import { checkDatabaseHealth, initDatabase } from "./db.js";
import { openlist, OpenListError } from "./openlist.js";
import { apiRouter } from "./routes/fs.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const clientDistDir = path.resolve(__dirname, "../../client/dist");

const app = express();

app.use(cors());
app.use(express.json({ limit: "2mb" }));

// Health check endpoints (accessible both directly and via Caddy /api/organiser)
const healthHandler = async (_req: Request, res: Response) => {
  const [dbOk, ol] = await Promise.all([checkDatabaseHealth(), openlist.ping()]);
  const status = ol.reachable ? "ok" : "degraded";
  res.status(200).json({
    status,
    service: "folder-organiser",
    database: dbOk ? "ok" : "unavailable",
    openlist: ol.reachable ? "ok" : "unreachable",
    openlistUrl: config.openlist.url,
    openlistError: ol.error,
  });
};

app.get("/health", healthHandler);
app.get(`${config.basePath}/health`, healthHandler);

// Mount REST API on both /api/organiser/api and /api for Caddy + direct port 3004 access
app.use(`${config.basePath}/api`, apiRouter);
app.use("/api", apiRouter);

// Serve built React SPA on both /api/organiser and /
if (fs.existsSync(clientDistDir)) {
  app.use(config.basePath, express.static(clientDistDir));
  app.use("/", express.static(clientDistDir));

  app.get(`${config.basePath}/{*splat}`, (_req, res) => {
    res.sendFile(path.join(clientDistDir, "index.html"));
  });

  app.get("/{*splat}", (_req, res) => {
    res.sendFile(path.join(clientDistDir, "index.html"));
  });
} else {
  app.get("/", (_req, res) => {
    res.json({
      service: "folder-organiser",
      status: "ok",
      message: "Backend API is running. Client build not found in client/dist.",
    });
  });
}

// Error handler
app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof OpenListError) {
    res.status(err.status).json({ error: err.message, code: err.code });
    return;
  }

  const message = err instanceof Error ? err.message : "Internal server error";
  console.error("Unhandled server error:", err);
  res.status(500).json({ error: message });
});

async function start() {
  try {
    await initDatabase();
    console.log("PostgreSQL schema initialized");
  } catch (err) {
    console.warn(
      "PostgreSQL not ready at startup (history/undo will retry on requests):",
      err instanceof Error ? err.message : err
    );
  }

  app.listen(config.port, "0.0.0.0", () => {
    console.log(
      `folder-organiser listening on :${config.port} (basePath=${config.basePath}, openlist=${config.openlist.url})`
    );
  });
}

start();
