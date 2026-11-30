import express from "express";
import authRoutes from "./authRoutes.js";
import launcherAuthRoutes from "./launcherAuth.js";
import publicRoutes from "./publicRoutes.js";
import arenaRoutes from "./arenaRoutes.js";
import launcherRoutes from "./launcherRoutes.js";
import adminRoutes from "./adminRoutes.js";
import rewardRoutes from "./rewardRoutes.js";
import { corsOrigins, isProduction } from "./config.js";
import { databaseHealth } from "./db.js";
import { assertProductionSecrets } from "./security.js";

export function createApp() {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1);

  app.use((req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    res.setHeader("X-Frame-Options", "DENY");
    if (isProduction()) res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
    const origin = req.headers.origin;
    if (origin && corsOrigins().includes(origin)) {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Vary", "Origin");
      res.setHeader("Access-Control-Allow-Credentials", "true");
      res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type, X-OGFN-Client, X-OGFN-Device");
      res.setHeader("Access-Control-Allow-Methods", "GET, POST, PATCH, DELETE, OPTIONS");
    }
    if (req.method === "OPTIONS") {
      if (origin && !corsOrigins().includes(origin)) {
        res.status(403).json({ error: "Origin not allowed" });
        return;
      }
      res.status(204).end();
      return;
    }
    next();
  });

  app.use(express.json({ limit: "1mb" }));
  app.use(express.urlencoded({ extended: false, limit: "64kb" }));

  app.get("/api/health", async (_req, res) => {
    try {
      assertProductionSecrets();
      const health = await databaseHealth();
      res.status(health.ok ? 200 : 503).json({
        ok: health.ok,
        database: isProduction()
          ? { ok: health.ok, latencyMs: health.latencyMs }
          : health,
        service: "nexium-vercel-api",
        runtime: process.env.VERCEL ? "vercel" : "local",
        version: "1.0.0",
        checkedAt: new Date().toISOString(),
      });
    } catch (error) {
      res.status(503).json({ ok: false, error: (error as Error).message });
    }
  });

  app.get("/api/v1/health", async (_req, res) => {
    try {
      assertProductionSecrets();
      const health = await databaseHealth();
      res.status(health.ok ? 200 : 503).json({
        ok: health.ok,
        database: isProduction()
          ? { ok: health.ok, latencyMs: health.latencyMs }
          : health,
        service: "nexium-vercel-api",
        runtime: process.env.VERCEL ? "vercel" : "local",
        checkedAt: new Date().toISOString(),
      });
    } catch (error) {
      res.status(503).json({ ok: false, error: (error as Error).message });
    }
  });

  app.use("/api/v1/auth", launcherAuthRoutes());
  app.use("/api/v1/auth", authRoutes());
  app.use("/api/v1", publicRoutes());
  app.use("/api/v1/arena", arenaRoutes());
  app.use("/api/v1", rewardRoutes());
  app.use("/api/v1/launcher", launcherRoutes());
  app.use("/api/v1/admin", adminRoutes());

  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "API route not found" });
  });

  app.use((error: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    if (error?.type === "entity.parse.failed") {
      res.status(400).json({ error: "Invalid JSON body" });
      return;
    }
    console.error("[api]", error);
    res.status(500).json({ error: "Internal server error" });
  });

  return app;
}

const app = createApp();
export default app;
