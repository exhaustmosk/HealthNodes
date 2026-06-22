import type { Request, Response, NextFunction } from "express";

import { PatientKeyRepository } from "../services/patientKeyRepository";
import { permissionVerificationService } from "../services/permissionVerification";
import type { PermissionPayload } from "../types/access";
import {
  generateTemporaryAccessKey,
  runAiSecurityChecks,
} from "../pipeline/temporaryAccessKey";
import { config } from "../config";
import {
  sendForbidden,
  sendUnauthorized,
} from "../utils/secureErrors";

/**
 * Binds PermissionVerificationService + PatientKeyRepository into Express.
 * Runs after gatekeeperMiddleware + body parser + requirePermissionBody.
 */
export function createPermissionVerificationMiddleware(repo: PatientKeyRepository) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const gate = req.gatekeeper;
      if (!gate) {
        sendUnauthorized(res);
        return;
      }

      const payload = req.body as PermissionPayload;

      const patientKey = await repo.fetchPatientSigningKey(gate.patientId);
      if (!patientKey) {
        // Same response as bad signature — do not reveal whether the patient exists.
        sendUnauthorized(res);
        return;
      }

      const result = permissionVerificationService.verify({
        headers: gate,
        payload,
        patientKey,
      });

      if (!result.ok) {
        if (result.reason === "expired") {
          sendForbidden(res);
          return;
        }
        sendUnauthorized(res);
        return;
      }

      req.verifiedPermission = result.payload;
      next();
    } catch {
      sendUnauthorized(res);
    }
  };
}

/**
 * Final gatekeeper-route handler: verified permission → temporary key → AI checks hook.
 */
export function createAccessPipelineHandler(ttlSeconds: number) {
  return async (req: Request, res: Response): Promise<void> => {
    const gate = req.gatekeeper;
    const permission = req.verifiedPermission;

    if (!gate || !permission) {
      sendUnauthorized(res);
      return;
    }

    const tempKey = generateTemporaryAccessKey({
      patientId: gate.patientId,
      requesterId: gate.requesterId,
      permission,
      ttlSeconds,
    });

    const aiGate = await runAiSecurityChecks(tempKey, {
      supabaseUrl: config.supabaseUrl,
      supabaseServiceRoleKey: config.supabaseServiceRoleKey,
      ingestApiUrl: config.ingestApiUrl,
    });
    if (!aiGate.allowed) {
      sendForbidden(res);
      return;
    }

    req.temporaryAccessKey = tempKey;

    res.status(200).json({
      status: "authorized",
      key_id: tempKey.keyId,
      expires_at: tempKey.expiresAt,
      scopes: tempKey.scopes,
      pipeline_stage: tempKey.pipelineStage,
      ai_security: {
        clinical_risk: aiGate.clinicalRisk,
        fraud_risk: aiGate.fraudRisk,
        used_live_agents: aiGate.usedLiveAgents,
        notes: aiGate.notes,
      },
      message: "Temporary access key issued. AI security checks passed.",
    });
  };
}
