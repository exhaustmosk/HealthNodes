import type { Ionicons } from "@expo/vector-icons";

import type {
  ActivityType,
  AppointmentStatus,
  AppointmentType,
  ConsentStatus,
  NodeGroup,
  RequestStatus,
  VaultRecordStatus,
} from "./database.types";

export type {
  ActivityType,
  AppointmentStatus,
  AppointmentType,
  ConsentStatus,
  NodeGroup,
  RequestStatus,
  VaultRecordStatus,
};

type IoniconName = keyof typeof Ionicons.glyphMap;

/** The original document persisted in the private `vault-documents` bucket. */
export type VaultAttachment = {
  storagePath: string;
  fileName: string;
  mimeType: string;
  fileSize: number | null;
};

export type VaultRecord = {
  id: string;
  categoryId: string;
  title: string;
  subtitle: string;
  date: string;
  provider: string;
  status: VaultRecordStatus;
  encrypted: boolean;
  tags: string[];
  summary: string;
  /** Present when the patient attached an original file to this record. */
  attachment: VaultAttachment | null;
  /** 0 = legacy plaintext, 1+ = XChaCha20 envelope (migration 0006). */
  encryptionVersion?: number;
  fileNonce?: string | null;
  wrappedDek?: string | null;
  dekWrapNonce?: string | null;
};

export type VaultCategory = {
  id: string;
  slug: string;
  label: string;
  icon: IoniconName;
  description: string;
  records: VaultRecord[];
};

export type Doctor = {
  id: string;
  name: string;
  specialty: string;
  hospital: string;
  rating: number;
  available: string;
  phone: string;
  email: string;
  nextSlot: string;
};

export type Appointment = {
  id: string;
  doctorId: string | null;
  doctorName: string;
  specialty: string;
  hospital: string;
  date: string;
  time: string;
  type: AppointmentType;
  status: AppointmentStatus;
  notes?: string | null;
};

export type AccessRequest = {
  id: string;
  entity: string;
  doctor: string;
  department: string;
  purpose: string;
  requestedAt: string;
  requestedAtIso: string;
  requestedDate: string;
  requestedNodes: string[];
  notRequestedNodes: string[];
  accessDuration: string;
  riskScore: string;
  aiSummary: string;
  /** Entity request signature verified against registered public key. */
  verified: boolean;
  status: RequestStatus;
  entityId: string | null;
  payloadHash: string | null;
  requesterSignature: string | null;
  patientSignature: string | null;
  signatureVerified: boolean;
  requestPayload: import("@/lib/crypto").AccessRequestPayload | null;
};

export type ConsentToken = {
  id: string;
  grantee: string;
  scope: string;
  status: ConsentStatus;
  expiresLabel: string;
  payloadHash: string | null;
  patientSignature: string | null;
  signatureAlgorithm: string;
  authorizationPayload: import("@/lib/crypto").AuthorizationPayload | null;
  signatureVerified: boolean;
  requestId: string | null;
  recordKeyGrants: import("@/lib/envelope").RecordKeyGrantPayload[];
};

export type SecurityLog = {
  id: string;
  message: string;
  icon: IoniconName;
  time: string;
  createdAt: string;
};

export type ActivityItem = {
  id: string;
  title: string;
  subtitle: string;
  type: ActivityType;
  time: string;
  createdAt: string;
};

/** User-tunable settings, persisted as JSONB on profiles.preferences. */
export type Preferences = {
  aiAnomalyMonitoring: boolean;
  requireApproval: boolean;
  shareCrossLinks: boolean;
  notifyAccessRequests: boolean;
  notifyAppointments: boolean;
  notifySecurityAlerts: boolean;
};

export const DEFAULT_PREFERENCES: Preferences = {
  aiAnomalyMonitoring: true,
  requireApproval: true,
  shareCrossLinks: false,
  notifyAccessRequests: true,
  notifyAppointments: true,
  notifySecurityAlerts: true,
};

export type ClinicalSafetyFindingType =
  | "drug_interaction"
  | "duplicate_medication"
  | "allergy_conflict"
  | "safety_risk";

export type ClinicalSafetySeverity = "critical" | "high" | "moderate" | "low" | "info";

export type ClinicalSafetyRiskLevel = "none" | "low" | "moderate" | "high" | "critical";

export type ClinicalSafetyFinding = {
  id: string;
  type: ClinicalSafetyFindingType;
  severity: ClinicalSafetySeverity;
  title: string;
  detail: string;
  medicationsInvolved: string[];
  recommendation: string;
};

export type ClinicalSafetyReport = {
  id: string;
  consentId: string | null;
  authorization: string;
  riskLevel: ClinicalSafetyRiskLevel;
  medicationCount: number;
  allergyCount: number;
  findingCount: number;
  findings: ClinicalSafetyFinding[];
  summary: string;
  usedAi: boolean;
  createdAt: string;
};

export type FraudFindingType =
  | "doctor_shopping"
  | "duplicate_rx"
  | "refill_anomaly"
  | "controlled_substance_risk"
  | "provider_anomaly"
  | "insurance_mismatch"
  | "pattern_anomaly";

export type FraudSeverity = "critical" | "high" | "moderate" | "low" | "info";

export type FraudRiskLevel = "none" | "low" | "moderate" | "high" | "critical";

export type FraudFinding = {
  id: string;
  type: FraudFindingType;
  severity: FraudSeverity;
  title: string;
  detail: string;
  recordsInvolved: string[];
  recommendation: string;
};

export type FraudReport = {
  id: string;
  consentId: string | null;
  authorization: string;
  riskLevel: FraudRiskLevel;
  prescriptionCount: number;
  insuranceCount: number;
  findingCount: number;
  findings: FraudFinding[];
  summary: string;
  usedAi: boolean;
  createdAt: string;
};

export type Profile = {
  id: string;
  fullName: string;
  healthHandle: string | null;
  greeting: string;
  securityScore: number;
  preferences: Preferences;
  publicKey: string | null;
  keyFingerprint: string | null;
  keyAlgorithm: string | null;
  keyCreatedAt: string | null;
};
