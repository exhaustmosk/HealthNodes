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
  requestedDate: string;
  requestedNodes: string[];
  notRequestedNodes: string[];
  accessDuration: string;
  riskScore: string;
  aiSummary: string;
  verified: boolean;
  status: RequestStatus;
};

export type ConsentToken = {
  id: string;
  grantee: string;
  scope: string;
  status: ConsentStatus;
  expiresLabel: string;
};

export type SecurityLog = {
  id: string;
  message: string;
  icon: IoniconName;
  time: string;
};

export type ActivityItem = {
  id: string;
  title: string;
  subtitle: string;
  type: ActivityType;
  time: string;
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

export type Profile = {
  id: string;
  fullName: string;
  healthHandle: string | null;
  greeting: string;
  securityScore: number;
  preferences: Preferences;
};
