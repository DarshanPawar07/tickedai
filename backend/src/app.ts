import helmet from "helmet";
import cookieParser from "cookie-parser";
import { rateLimit } from "express-rate-limit";
import { auth, owned, requireUser } from "./auth";
import { assessmentStore } from "./storage/assessment.store";
import express from "express";
import cors from "cors";

import assessmentRoutes from "./routes/assessment.routes";
import extractionRoutes from "./routes/extraction.routes";
import mappingRoutes from "./routes/mapping.routes";
import processRoutes from "./routes/process.routes";
import evaluationRoutes from "./routes/evaluation.routes";

import { errorMiddleware } from "./middleware/error.middleware";

const app = express();
app.use(
  helmet({
    strictTransportSecurity:
      process.env.NODE_ENV === "production" ? undefined : false,
    contentSecurityPolicy:
      process.env.NODE_ENV === "production" ? undefined : false,
  }),
);
app.use(cookieParser());
if (process.env.TRUST_PROXY_HOPS)
  app.set("trust proxy", Number(process.env.TRUST_PROXY_HOPS));
app.disable("x-powered-by");
app.set("json replacer", (key: string, value: unknown) =>
  [
    "path",
    "imagePath",
    "lastError",
    "error",
    "answerBlocks",
    "ownerId",
  ].includes(key)
    ? undefined
    : value,
);
app.use((_req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});

/**
 * ============================================================
 * CORS
 * ============================================================
 */

const origins = (process.env.FRONTEND_URL || "http://localhost:3000")
  .split(",")
  .map((url) => url.trim());
app.use((req, res, next) => {
  const origin = req.get("Origin");
  if (
    (origin && !origins.includes(origin)) ||
    (!origin &&
      req.get("Sec-Fetch-Site") === "cross-site" &&
      req.method !== "GET")
  ) {
    res.status(403).json({ success: false, message: "Origin is not allowed." });
    return;
  }
  next();
});
app.use(cors({ origin: origins, credentials: true }));

/**
 * ============================================================
 * BODY PARSER
 * ============================================================
 */

app.use(express.json({ limit: "16kb" }));

/**
 * ============================================================
 * HEALTH CHECK
 * ============================================================
 */

app.get("/api/health", (_req, res) => {
  res.status(200).json({
    success: true,
    message: "tickedai is running",
  });
});

/**
 * ============================================================
 * ASSESSMENT APIs
 * ============================================================
 *
 * POST /api/assessment
 * GET  /api/assessment/:assessmentId
 */

app.use("/api/auth", auth);
app.use("/api", ...requireUser);
app.use(
  "/api",
  rateLimit({
    windowMs: 3600000,
    limit: 120,
    skip: (req) => req.method !== "POST",
    keyGenerator: (_req, res) => res.locals.user.id,
    message: { message: "Hourly request limit reached. Try again later." },
  }),
);
for (const router of [
  assessmentRoutes,
  processRoutes,
  extractionRoutes,
  mappingRoutes,
  evaluationRoutes,
])
  router.param("assessmentId", owned);
app.get("/api/assessment", (_req, res) => {
  res.json({ assessments: assessmentStore.list(res.locals.user.id) });
});

app.use("/api/assessment", assessmentRoutes);

/**
 * ============================================================
 * PROCESS APIs
 * ============================================================
 *
 * POST /api/assessment/:assessmentId/process
 * GET  /api/assessment/:assessmentId/process-status
 * GET  /api/assessment/:assessmentId/process-dry-run
 */

app.use("/api/assessment", processRoutes);

/**
 * ============================================================
 * EXTRACTION APIs
 * ============================================================
 *
 * POST /api/extraction/questions/:assessmentId
 * POST /api/extraction/answers/:assessmentId
 * POST /api/extraction/answers/:assessmentId/pages
 */

app.use("/api/extraction", extractionRoutes);

/**
 * ============================================================
 * MAPPING APIs
 * ============================================================
 *
 * POST /api/extraction/mapping/:assessmentId
 */

app.use("/api/extraction", mappingRoutes);

/**
 * ============================================================
 * EVALUATION APIs
 * ============================================================
 *
 * POST /api/evaluation/:assessmentId
 * POST /api/evaluation/:assessmentId/:questionId
 * GET  /api/evaluation/:assessmentId
 * GET  /api/evaluation/:assessmentId/summary
 * GET  /api/evaluation/:assessmentId/result
 */

app.use("/api/evaluation", evaluationRoutes);

/**
 * ============================================================
 * GLOBAL ERROR HANDLER
 * ============================================================
 *
 * MUST remain last.
 */

app.use(errorMiddleware);

export default app;
