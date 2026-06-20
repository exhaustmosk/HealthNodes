import type { Ionicons } from "@expo/vector-icons";

export type VaultRecordStatus = "verified" | "pending" | "expired";

export type VaultRecord = {
  id: string;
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
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  description: string;
  records: VaultRecord[];
};

export const VAULT_CATEGORIES: VaultCategory[] = [
  {
    id: "rx",
    label: "Prescriptions",
    icon: "document-text-outline",
    description: "Active and archived medication prescriptions",
    records: [
      { id: "rx-01", title: "Atorvastatin 20mg", subtitle: "1 tablet · nightly", date: "Jun 12, 2026", provider: "Dr. Amit Patel", status: "verified", encrypted: true, tags: ["Cardiology", "Cholesterol"], summary: "Statin therapy for LDL management. Last refill verified by Apponimed Pharmacy." },
      { id: "rx-02", title: "Metformin 500mg", subtitle: "1 tablet · twice daily", date: "May 28, 2026", provider: "Dr. Priya Sharma", status: "verified", encrypted: true, tags: ["Endocrine", "Diabetes"], summary: "Type 2 diabetes maintenance dose. HbA1c stable at 6.4%." },
      { id: "rx-03", title: "Amlodipine 5mg", subtitle: "1 tablet · morning", date: "May 15, 2026", provider: "Dr. Amit Patel", status: "verified", encrypted: true, tags: ["Cardiology", "BP"], summary: "Hypertension control. BP avg 128/82 over last 30 days." },
      { id: "rx-04", title: "Vitamin D3 60k IU", subtitle: "1 sachet · weekly", date: "Apr 02, 2026", provider: "Dr. Priya Sharma", status: "verified", encrypted: true, tags: ["Supplement"], summary: "Deficiency correction course — 8 weeks completed." },
      { id: "rx-05", title: "Pantoprazole 40mg", subtitle: "1 tablet · before breakfast", date: "Mar 18, 2026", provider: "City General Hospital", status: "expired", encrypted: true, tags: ["GI"], summary: "GERD acute phase — course ended. No renewal requested." },
      { id: "rx-06", title: "Azithromycin 500mg", subtitle: "3-day course", date: "Feb 10, 2026", provider: "Dr. Kavitha Menon", status: "expired", encrypted: true, tags: ["Antibiotic"], summary: "Upper respiratory infection. Course completed without adverse events." },
    ],
  },
  {
    id: "lab",
    label: "Lab Reports",
    icon: "flask-outline",
    description: "Blood work, panels, and diagnostic results",
    records: [
      { id: "lab-01", title: "Lipid Profile", subtitle: "LDL 98 · HDL 52 · TG 140", date: "Jun 08, 2026", provider: "Apollo Diagnostics", status: "verified", encrypted: true, tags: ["Cardiology"], summary: "Within target range on current statin therapy." },
      { id: "lab-02", title: "HbA1c", subtitle: "6.4%", date: "Jun 08, 2026", provider: "Apollo Diagnostics", status: "verified", encrypted: true, tags: ["Endocrine"], summary: "Improved from 6.9% six months ago." },
      { id: "lab-03", title: "Complete Blood Count", subtitle: "All parameters normal", date: "May 20, 2026", provider: "City General Lab", status: "verified", encrypted: true, tags: ["Routine"], summary: "No anemia or leukocyte abnormalities detected." },
      { id: "lab-04", title: "Liver Function Test", subtitle: "ALT 22 · AST 19", date: "May 20, 2026", provider: "City General Lab", status: "verified", encrypted: true, tags: ["Hepatic"], summary: "Normal hepatic panel — safe to continue statin." },
      { id: "lab-05", title: "Renal Function Panel", subtitle: "Creatinine 0.9 mg/dL", date: "May 20, 2026", provider: "City General Lab", status: "verified", encrypted: true, tags: ["Renal"], summary: "eGFR > 90. No dose adjustment needed." },
      { id: "lab-06", title: "Thyroid Panel (TSH)", subtitle: "TSH 2.1 mIU/L", date: "Apr 14, 2026", provider: "Apollo Diagnostics", status: "verified", encrypted: true, tags: ["Endocrine"], summary: "Euthyroid. Annual recheck recommended." },
    ],
  },
  {
    id: "allergy",
    label: "Allergies",
    icon: "warning-outline",
    description: "Documented allergies and adverse reactions",
    records: [
      { id: "alg-01", title: "Penicillin", subtitle: "Severe · Anaphylaxis risk", date: "Jan 05, 2020", provider: "City General Hospital", status: "verified", encrypted: true, tags: ["Drug", "Critical"], summary: "Documented anaphylactic reaction in 2019. Absolute contraindication." },
      { id: "alg-02", title: "Shellfish", subtitle: "Moderate · Urticaria", date: "Mar 12, 2018", provider: "Self-reported", status: "verified", encrypted: true, tags: ["Food"], summary: "Hives and facial swelling within 30 minutes of ingestion." },
      { id: "alg-03", title: "Latex", subtitle: "Mild · Contact dermatitis", date: "Aug 22, 2021", provider: "Dr. Kavitha Menon", status: "verified", encrypted: true, tags: ["Environmental"], summary: "Localized rash from surgical gloves. Non-sterile alternatives used." },
      { id: "alg-04", title: "Ibuprofen", subtitle: "Mild · GI upset", date: "Nov 03, 2023", provider: "Dr. Priya Sharma", status: "pending", encrypted: true, tags: ["Drug"], summary: "Nausea reported. Awaiting clinician confirmation for chart update." },
    ],
  },
  {
    id: "imaging",
    label: "Imaging & Scans",
    icon: "scan-outline",
    description: "Radiology, MRI, CT, and ultrasound reports",
    records: [
      { id: "img-01", title: "Chest X-Ray", subtitle: "PA view · No acute findings", date: "Jun 01, 2026", provider: "City General Radiology", status: "verified", encrypted: true, tags: ["X-Ray"], summary: "Clear lung fields. No cardiomegaly." },
      { id: "img-02", title: "ECG (12-lead)", subtitle: "Normal sinus rhythm", date: "Jun 01, 2026", provider: "City General Cardiology", status: "verified", encrypted: true, tags: ["Cardiac"], summary: "HR 72 bpm. No ST-T changes." },
      { id: "img-03", title: "Abdominal Ultrasound", subtitle: "Liver & gallbladder normal", date: "Mar 22, 2026", provider: "Apollo Imaging", status: "verified", encrypted: true, tags: ["Ultrasound"], summary: "No cholelithiasis. Liver echotexture homogeneous." },
      { id: "img-04", title: "MRI Lumbar Spine", subtitle: "Mild L4-L5 disc bulge", date: "Jan 15, 2026", provider: "Apollo Imaging", status: "verified", encrypted: true, tags: ["MRI"], summary: "No nerve root compression. Conservative management advised." },
    ],
  },
  {
    id: "insurance",
    label: "Insurance Documents",
    icon: "shield-outline",
    description: "Policy cards, claims, and coverage letters",
    records: [
      { id: "ins-01", title: "Star Health Policy Card", subtitle: "Policy #SH-2024-88421", date: "Apr 01, 2026", provider: "Star Health Insurance", status: "verified", encrypted: true, tags: ["Active"], summary: "Family floater · ₹5L coverage · Valid until Mar 2027." },
      { id: "ins-02", title: "Pre-Auth Approval — Cardiology", subtitle: "Auth #PA-99201", date: "May 30, 2026", provider: "Star Health Insurance", status: "verified", encrypted: true, tags: ["Pre-Auth"], summary: "Approved for City General consultation. Valid 30 days." },
      { id: "ins-03", title: "Claim Settlement Letter", subtitle: "Claim #CL-44102 · ₹12,400", date: "Feb 18, 2026", provider: "Star Health Insurance", status: "verified", encrypted: true, tags: ["Claim"], summary: "Lab panel reimbursement settled to registered account." },
    ],
  },
  {
    id: "timeline",
    label: "Medical Timeline",
    icon: "time-outline",
    description: "Chronological history of vault events",
    records: [
      { id: "tl-01", title: "Cardiology Follow-up", subtitle: "BP review · Medication adjusted", date: "Jun 12, 2026", provider: "Dr. Amit Patel", status: "verified", encrypted: true, tags: ["Visit"], summary: "Amlodipine dose maintained. Next visit in 3 months." },
      { id: "tl-02", title: "Pharmacy Verification", subtitle: "Atorvastatin node signed", date: "Jun 10, 2026", provider: "Apponimed Pharmacy", status: "verified", encrypted: true, tags: ["Verification"], summary: "Cryptographic signature applied to medication record." },
      { id: "tl-03", title: "Lab Panel Drawn", subtitle: "Lipid + HbA1c + CBC", date: "Jun 08, 2026", provider: "Apollo Diagnostics", status: "verified", encrypted: true, tags: ["Lab"], summary: "Fasting sample collected at 7:30 AM." },
      { id: "tl-04", title: "Access Granted", subtitle: "Apollo Hospital · 24h window", date: "Jun 05, 2026", provider: "Vault Access Control", status: "expired", encrypted: true, tags: ["Access"], summary: "Prescriptions + Allergies shared. Expired automatically." },
      { id: "tl-05", title: "Vault Key Rotation", subtitle: "Asymmetric pair refreshed", date: "Jun 01, 2026", provider: "HealthNode Security", status: "verified", encrypted: true, tags: ["Security"], summary: "Scheduled rotation completed. Zero downtime." },
      { id: "tl-06", title: "Endocrine Consultation", subtitle: "Diabetes management review", date: "May 28, 2026", provider: "Dr. Priya Sharma", status: "verified", encrypted: true, tags: ["Visit"], summary: "Metformin continued. Dietary counseling provided." },
    ],
  },
];

/** Flat lookup for search across all categories. */
export function getAllVaultRecords() {
  return VAULT_CATEGORIES.flatMap((cat) =>
    cat.records.map((r) => ({ ...r, categoryId: cat.id, categoryLabel: cat.label })),
  );
}

export function getCategoryById(id: string) {
  return VAULT_CATEGORIES.find((c) => c.id === id);
}

export function getRecordById(recordId: string) {
  for (const cat of VAULT_CATEGORIES) {
    const record = cat.records.find((r) => r.id === recordId);
    if (record) return { record, category: cat };
  }
  return null;
}
