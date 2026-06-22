import { INGEST_API_URL, isIngestConfigured } from "@/lib/config";
import type { ClinicalSafetyFinding, ClinicalSafetyReport, FraudFinding, FraudReport } from "@/lib/models";

export type AgentChatType = "clinical_safety" | "fraud";

export type AgentChatTurn = {
  role: "user" | "assistant";
  content: string;
};

type ReportContext = {
  summary: string;
  risk_level: string;
  findings: Array<Record<string, unknown>>;
};

function safetyToContext(report: ClinicalSafetyReport): ReportContext {
  return {
    summary: report.summary,
    risk_level: report.riskLevel,
    findings: report.findings.map((f: ClinicalSafetyFinding) => ({
      id: f.id,
      type: f.type,
      severity: f.severity,
      title: f.title,
      detail: f.detail,
      recommendation: f.recommendation,
      medications_involved: f.medicationsInvolved,
    })),
  };
}

function fraudToContext(report: FraudReport): ReportContext {
  return {
    summary: report.summary,
    risk_level: report.riskLevel,
    findings: report.findings.map((f: FraudFinding) => ({
      id: f.id,
      type: f.type,
      severity: f.severity,
      title: f.title,
      detail: f.detail,
      recommendation: f.recommendation,
      records_involved: f.recordsInvolved,
    })),
  };
}

function offlineAgentReply(
  agentType: AgentChatType,
  message: string,
  report: ClinicalSafetyReport | FraudReport,
): string {
  const q = message.toLowerCase();
  const findings =
    agentType === "clinical_safety"
      ? (report as ClinicalSafetyReport).findings
      : (report as FraudReport).findings;

  if (findings.length === 0) {
    return `Your scan shows ${report.riskLevel} risk with no specific flags. ${report.summary} Ask about next steps or whether you're safe to continue current medications with your doctor.`;
  }

  const high = findings.filter((f) => f.severity === "critical" || f.severity === "high");

  if (/highest|worst|critical|serious|urgent/.test(q)) {
    const f = high[0] ?? findings[0]!;
    return `Highest priority: **${f.title}** (${f.severity}). ${f.detail} ${f.recommendation ? `→ ${f.recommendation}` : ""}`;
  }

  if (/what should|next step|do i|should i/.test(q)) {
    const recs = findings
      .slice(0, 3)
      .map((f) => f.recommendation)
      .filter(Boolean);
    if (recs.length) {
      return `Recommended actions: ${recs.join(" · ")} Discuss these with your clinician.`;
    }
  }

  if (/explain|mean|why|what is/.test(q)) {
    const f = findings[0]!;
    return `${f.title}: ${f.detail} ${f.recommendation ?? ""}`;
  }

  return `${report.summary} You have ${findings.length} finding(s). Ask about your highest risk item or what to do next.`;
}

export async function sendAgentChatMessage(opts: {
  patientId: string;
  agentType: AgentChatType;
  message: string;
  history: AgentChatTurn[];
  report: ClinicalSafetyReport | FraudReport;
}): Promise<{ reply: string; usedAi: boolean }> {
  const reportContext =
    opts.agentType === "clinical_safety"
      ? safetyToContext(opts.report as ClinicalSafetyReport)
      : fraudToContext(opts.report as FraudReport);

  if (isIngestConfigured) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 45_000);
      const response = await fetch(`${INGEST_API_URL}/agent/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          patient_id: opts.patientId,
          agent_type: opts.agentType,
          message: opts.message,
          history: opts.history,
          report_context: reportContext,
        }),
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (response.ok) {
        const data = (await response.json()) as { reply: string; used_ai: boolean };
        return { reply: data.reply, usedAi: data.used_ai };
      }
    } catch {
      /* fall through to offline */
    }
  }

  return {
    reply: offlineAgentReply(opts.agentType, opts.message, opts.report),
    usedAi: false,
  };
}

export const CLINICAL_SAFETY_SUGGESTIONS = [
  "What is my highest risk finding?",
  "Should I contact my doctor?",
  "Explain the allergy conflict",
];

export const FRAUD_SUGGESTIONS = [
  "What looks most suspicious?",
  "Is this doctor shopping?",
  "What should I tell my pharmacy?",
];
