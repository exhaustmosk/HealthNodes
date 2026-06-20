/** Shared mock data across SovereignRx-style screens. */

export const MOCK_USER = {
  name: "Rahul Verma",
  greeting: "Good morning",
} as const;

export const MOCK_ACCESS_REQUESTS = [
  {
    id: "req-001",
    entity: "Apollo Hospital",
    doctor: "Dr. Abhishek Ranjan",
    department: "Cardiology",
    purpose: "Cardiology Consultation",
    requestedAt: "2h ago",
    requestedDate: "Today, 10:30 AM",
    requestedNodes: ["Prescriptions", "Allergies"],
    notRequestedNodes: ["Insurance History", "Imaging & Scans"],
    accessDuration: "24 Hours",
    riskScore: "Low",
    aiSummary:
      "Request aligns with consultation scope. No overreach detected — only prescriptions and allergies are requested.",
    verified: true,
  },
  {
    id: "req-002",
    entity: "Apponimed Pharmacy",
    doctor: "Pharmacy Verification",
    department: "Medication Safety",
    purpose: "Prescription Verification",
    requestedAt: "5h ago",
    requestedDate: "Today, 07:15 AM",
    requestedNodes: ["Medications"],
    notRequestedNodes: ["Lab Reports", "Insurance Documents"],
    accessDuration: "1 Hour",
    riskScore: "Low",
    aiSummary:
      "Single-node medication verification. Cryptographic signature required.",
    verified: true,
  },
] as const;

export const MOCK_VAULT_CATEGORIES = [
  { id: "rx", label: "Prescriptions", icon: "document-text-outline", count: 6 },
  { id: "lab", label: "Lab Reports", icon: "flask-outline", count: 6 },
  { id: "allergy", label: "Allergies", icon: "warning-outline", count: 4 },
  { id: "imaging", label: "Imaging & Scans", icon: "scan-outline", count: 4 },
  { id: "insurance", label: "Insurance Documents", icon: "shield-outline", count: 3 },
  { id: "timeline", label: "Medical Timeline", icon: "time-outline", count: 6 },
] as const;

export const MOCK_ACTIVITY = [
  {
    id: "act-001",
    title: "Pharmacy verified medication node",
    subtitle: "Apponimed Pharmacy · Cryptographic Signature",
    time: "10:42 AM",
    type: "verification" as const,
  },
  {
    id: "act-002",
    title: "AI Safety Agent scan completed",
    subtitle: "Prescription file · No conflicts found",
    time: "09:15 AM",
    type: "scan" as const,
  },
  {
    id: "act-003",
    title: "Access granted to Apollo Hospital",
    subtitle: "Prescriptions, Allergies · 24h window",
    time: "Yesterday",
    type: "access" as const,
  },
  {
    id: "act-004",
    title: "Vault key rotation completed",
    subtitle: "Asymmetric pair refreshed",
    time: "Yesterday",
    type: "security" as const,
  },
] as const;

export const MOCK_SNAPSHOT = [
  { id: "records", label: "Records", value: "247", icon: "folder-outline", tint: "#38BDF8" },
  { id: "permissions", label: "Permissions", value: "3", icon: "key-outline", tint: "#38BDF8" },
  { id: "security", label: "Security", value: "98%", icon: "shield-checkmark-outline", tint: "#38BDF8" },
  { id: "risk", label: "Risk Alert", value: "None", icon: "alert-circle-outline", tint: "#D97706" },
] as const;
