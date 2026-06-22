import express from "express";

import { config, patientKeyRepository } from "./container";
import {
  createAccessPipelineHandler,
  createPermissionVerificationMiddleware,
} from "./middleware/accessPipeline";
import { createRateLimiter } from "./middleware/createRateLimiter";
import {
  gatekeeperMiddleware,
  requirePermissionBody,
  GATEKEEPER_HEADER_NAMES,
} from "./middleware/gatekeeper";

/**
 * HealthNode Gatekeeper API
 *
 * Pipeline entry:
 *   Medical Records (Locked)
 *     → Gatekeeper (this service)
 *     → Patient Permission Verification (Ed25519 / RSA-SHA256 / ECDSA)
 *     → Temporary Key Generation
 *     → AI Security Checks (hook)
 *     → Re-locking (downstream)
 */
export function createApp() {
  const app = express();

  app.disable("x-powered-by");
  app.use(express.json({ limit: "32kb" }));

  const rateLimiter = createRateLimiter({
    windowMs: config.rateLimitWindowMs,
    maxRequests: config.rateLimitMaxRequests,
  });

  const verifyPermission = createPermissionVerificationMiddleware(patientKeyRepository);
  const issueAccess = createAccessPipelineHandler(config.tempAccessKeyTtlSeconds);

  app.get("/health", (_req, res) => {
    res.json({ status: "ok", service: "healthnode-gatekeeper" });
  });

  /**
   * Medical records access request — third-party entry point.
   * Hospitals / pharmacies must present patient-signed permission headers.
   */
  app.post(
    "/api/v1/medical-records/access",
    rateLimiter.middleware(),
    gatekeeperMiddleware,
    requirePermissionBody,
    verifyPermission,
    issueAccess,
  );

  app.get("/api/v1/gatekeeper/headers", (_req, res) => {
    res.json({
      required_headers: Object.values(GATEKEEPER_HEADER_NAMES),
      body: {
        patient_id: "uuid — must match x-patient-id",
        requester_id: "registered entity id — must match x-requester-id",
        accessScope: { scopes: ["Prescriptions", "Lab Reports"] },
        v: 1,
        type: "access_grant",
        issued_at: "ISO-8601",
        expires_at: "ISO-8601",
        nonce: "random hex",
      },
      signature: "Ed25519 (default) over canonical JSON of the full body",
    });
  });

  app.use((_req, res) => {
    res.status(404).json({ error: "Not found." });
  });

  return app;
}
