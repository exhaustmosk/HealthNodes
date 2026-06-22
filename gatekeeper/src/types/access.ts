/** Supported asymmetric algorithms for patient permission signatures. */
export type SignatureAlgorithm = "Ed25519" | "RSA-SHA256" | "ECDSA-secp256k1";

export type AccessScope = {
  /** Category labels or slugs the patient authorized (e.g. Prescriptions, Lab Reports). */
  scopes: string[];
  denied_scopes?: string[];
  purpose?: string;
  duration?: string;
  expires_at?: string;
};

/**
 * Payload the patient signs on-device before a third party submits an access request.
 * `accessScope` is the minimum field required by the gatekeeper spec; additional
 * fields align with HealthNode AuthorizationPayload for end-to-end compatibility.
 */
export type PermissionPayload = {
  v: number;
  type: "access_grant" | "data_request";
  patient_id: string;
  requester_id: string;
  accessScope: AccessScope;
  issued_at: string;
  expires_at: string;
  nonce: string;
};

export type GatekeeperHeaders = {
  requesterId: string;
  patientId: string;
  signature: string;
};

export type PatientSigningKey = {
  patientId: string;
  publicKey: string;
  algorithm: SignatureAlgorithm;
  fingerprint: string | null;
};

export type TemporaryAccessKey = {
  keyId: string;
  token: string;
  patientId: string;
  requesterId: string;
  scopes: string[];
  expiresAt: string;
  /** Next pipeline stage hands off to AI security checks with this handle. */
  pipelineStage: "ai_security_checks";
};

declare global {
  namespace Express {
    interface Request {
      gatekeeper?: GatekeeperHeaders;
      verifiedPermission?: PermissionPayload;
      temporaryAccessKey?: TemporaryAccessKey;
    }
  }
}

export {};
