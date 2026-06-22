import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useMemo, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { EmptyState, LoadingState } from "@/components/QueryStates";
import { AgentReportChat } from "@/components/AgentReportChat";
import { colors } from "@/constants/theme";
import {
  useActiveConsents,
  useFraudDetectionScan,
  useLatestFraudScan,
  useVaultCategories,
} from "@/hooks/useHealthData";
import { getQueryErrorMessage } from "@/lib/errors";
import type { FraudFinding, FraudReport } from "@/lib/models";
import { buildFraudContext } from "@/services/fraudDetection";

type FraudDetectionScreenProps = {
  onBack?: () => void;
};

type AuthMode = "self" | "consent";

const SEVERITY_STYLES: Record<
  FraudFinding["severity"],
  { bg: string; text: string; icon: keyof typeof Ionicons.glyphMap }
> = {
  critical: { bg: "bg-red-100", text: "text-red-700", icon: "skull-outline" },
  high: { bg: "bg-red-50", text: "text-red-600", icon: "alert-circle" },
  moderate: { bg: "bg-amber-light", text: "text-amber", icon: "warning" },
  low: { bg: "bg-surface-muted", text: "text-text-secondary", icon: "information-circle-outline" },
  info: { bg: "bg-accent-light", text: "text-accent-deep", icon: "bulb-outline" },
};

const TYPE_LABELS: Record<FraudFinding["type"], string> = {
  doctor_shopping: "Doctor shopping",
  duplicate_rx: "Duplicate Rx",
  refill_anomaly: "Refill anomaly",
  controlled_substance_risk: "Controlled substance",
  provider_anomaly: "Provider anomaly",
  insurance_mismatch: "Insurance mismatch",
  pattern_anomaly: "Pattern anomaly",
};

function FindingCard({ finding }: { finding: FraudFinding }) {
  const s = SEVERITY_STYLES[finding.severity];
  return (
    <View className="rounded-2xl border border-hairline bg-white p-4">
      <View className="flex-row items-start gap-3">
        <View className={`h-9 w-9 items-center justify-center rounded-xl ${s.bg}`}>
          <Ionicons
            name={s.icon}
            size={18}
            color={finding.severity === "critical" ? "#B91C1C" : colors.accentDeep}
          />
        </View>
        <View className="flex-1">
          <View className="flex-row flex-wrap items-center gap-2">
            <Text className={`text-[10px] font-bold uppercase ${s.text}`}>
              {finding.severity}
            </Text>
            <Text className="text-[10px] font-medium text-text-muted">
              {TYPE_LABELS[finding.type]}
            </Text>
          </View>
          <Text className="mt-1 text-sm font-semibold text-text-primary">{finding.title}</Text>
          <Text className="mt-1 text-xs leading-5 text-text-secondary">{finding.detail}</Text>
          {finding.recordsInvolved.length > 0 ? (
            <Text className="mt-2 text-[10px] text-text-muted">
              Records: {finding.recordsInvolved.join(" · ")}
            </Text>
          ) : null}
          {finding.recommendation ? (
            <View className="mt-3 rounded-xl bg-amber-light px-3 py-2">
              <Text className="text-xs leading-5 text-text-primary">{finding.recommendation}</Text>
            </View>
          ) : null}
        </View>
      </View>
    </View>
  );
}

function ReportSummary({ report }: { report: FraudReport }) {
  const riskColor =
    report.riskLevel === "critical" || report.riskLevel === "high"
      ? "text-red-600"
      : report.riskLevel === "moderate"
        ? "text-amber"
        : "text-accent";

  return (
    <View className="rounded-3xl border border-hairline bg-amber-light/50 p-5">
      <View className="flex-row items-center gap-2">
        <Ionicons name="eye" size={20} color={colors.amber} />
        <Text className="text-base font-bold text-text-primary">Latest scan</Text>
      </View>
      <Text className="mt-2 text-sm leading-5 text-text-secondary">{report.summary}</Text>
      <View className="mt-4 flex-row gap-3">
        <View className="flex-1 rounded-xl bg-white/80 px-3 py-2">
          <Text className="text-[10px] text-text-muted">Risk</Text>
          <Text className={`text-sm font-bold capitalize ${riskColor}`}>{report.riskLevel}</Text>
        </View>
        <View className="flex-1 rounded-xl bg-white/80 px-3 py-2">
          <Text className="text-[10px] text-text-muted">Flags</Text>
          <Text className="text-sm font-bold text-text-primary">{report.findingCount}</Text>
        </View>
        <View className="flex-1 rounded-xl bg-white/80 px-3 py-2">
          <Text className="text-[10px] text-text-muted">Rx / Insurance</Text>
          <Text className="text-sm font-bold text-text-primary">
            {report.prescriptionCount} / {report.insuranceCount}
          </Text>
        </View>
      </View>
      <Text className="mt-2 text-[10px] text-text-muted">
        {report.usedAi ? "AI-augmented pattern analysis" : "Rule-based pattern analysis"}
        {" · "}
        {report.authorization}
      </Text>
    </View>
  );
}

export default function FraudDetectionScreen({ onBack }: FraudDetectionScreenProps) {
  const router = useRouter();
  const { data: categories, isLoading: vaultLoading } = useVaultCategories();
  const consents = useActiveConsents();
  const latest = useLatestFraudScan();
  const scan = useFraudDetectionScan();

  const [authMode, setAuthMode] = useState<AuthMode>("self");
  const [consentId, setConsentId] = useState<string | null>(null);
  const [lastReport, setLastReport] = useState<FraudReport | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);

  const activeConsents = consents.data ?? [];
  const selectedConsent = activeConsents.find((c) => c.id === consentId) ?? null;

  const preview = useMemo(() => {
    if (!categories?.length) return null;
    return buildFraudContext(
      categories,
      authMode === "consent" ? selectedConsent : null,
    );
  }, [categories, authMode, selectedConsent]);

  const displayReport = lastReport ?? latest.data ?? null;

  const runScan = () => {
    if (!preview) {
      setLocalError("Vault data is still loading. Try again in a moment.");
      return;
    }
    if (authMode === "consent" && !consentId) {
      setLocalError("Select an active consent below before running the scan.");
      return;
    }
    if (preview.prescriptions.length === 0 && preview.insuranceRecords.length === 0) {
      setLocalError(
        "No prescriptions or insurance records in scope. Upload Rx/insurance to your vault first.",
      );
      return;
    }
    setLocalError(null);
    scan.mutate(preview, {
      onSuccess: (report) => setLastReport(report),
    });
  };

  const goBack = onBack ?? (() => router.back());

  return (
    <SafeAreaView className="flex-1 bg-white" edges={["top", "left", "right"]}>
      <ScrollView
        contentContainerClassName="px-6 pb-10 pt-4"
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <Pressable
          onPress={goBack}
          hitSlop={8}
          className="mb-4 h-10 w-10 items-center justify-center rounded-full border border-gray-200 bg-white active:opacity-80"
        >
          <Ionicons name="arrow-back" size={20} color={colors.textPrimary} />
        </Pressable>

        <Text className="text-2xl font-bold text-text-primary">Fraud Pattern Daemon</Text>
        <Text className="mt-1 text-sm text-text-muted">
          Detects suspicious prescription activity, unusual medication patterns, repeated requests,
          and insurance anomalies using privacy-preserving analytics.
        </Text>

        {vaultLoading ? (
          <LoadingState label="Loading vault data…" />
        ) : (
          <>
            <Text className="mt-8 text-xs font-semibold uppercase tracking-wider text-text-muted">
              Authorization scope
            </Text>
            <View className="mt-3 flex-row gap-2">
              <ScopeChip
                label="My full vault"
                active={authMode === "self"}
                onPress={() => {
                  setAuthMode("self");
                  setConsentId(null);
                  setLocalError(null);
                }}
              />
              <ScopeChip
                label="Active consent"
                active={authMode === "consent"}
                onPress={() => {
                  setAuthMode("consent");
                  if (!consentId && activeConsents[0]) {
                    setConsentId(activeConsents[0].id);
                  }
                }}
                disabled={activeConsents.length === 0}
              />
            </View>

            {authMode === "consent" ? (
              <View className="mt-3 gap-2">
                {activeConsents.length === 0 ? (
                  <Text className="text-xs text-text-muted">
                    No active consents — approve an access request first.
                  </Text>
                ) : (
                  activeConsents.map((token) => (
                    <Pressable
                      key={token.id}
                      onPress={() => {
                        setConsentId(token.id);
                        setLocalError(null);
                      }}
                      className={`rounded-2xl border px-4 py-3 active:opacity-90 ${
                        consentId === token.id
                          ? "border-amber bg-amber-light"
                          : "border-hairline bg-white"
                      }`}
                    >
                      <Text className="text-sm font-semibold text-text-primary">
                        {token.grantee}
                      </Text>
                      <Text className="text-xs text-text-muted">Scope: {token.scope}</Text>
                    </Pressable>
                  ))
                )}
              </View>
            ) : null}

            {preview ? (
              <View className="mt-5 rounded-2xl border border-hairline bg-surface-muted px-4 py-3">
                <Text className="text-xs text-text-muted">Records in scope</Text>
                <Text className="mt-0.5 text-sm font-semibold text-text-primary">
                  {preview.prescriptions.length} prescription(s) ·{" "}
                  {preview.insuranceRecords.length} insurance · {preview.timelineEvents.length}{" "}
                  timeline
                </Text>
                <Text className="mt-1 text-[10px] text-text-muted">{preview.authorizationLabel}</Text>
              </View>
            ) : null}

            <Pressable
              onPress={runScan}
              disabled={scan.isPending}
              android_ripple={{ color: "rgba(255,255,255,0.2)" }}
              style={{ backgroundColor: scan.isPending ? `${colors.amber}99` : colors.amber }}
              className="mt-6 w-full flex-row items-center justify-center gap-2 rounded-2xl py-4 active:opacity-90"
            >
              {scan.isPending ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Ionicons name="scan-outline" size={18} color="#FFFFFF" />
              )}
              <Text className="text-sm font-bold text-white">
                {scan.isPending ? "Analyzing patterns…" : "Run Fraud Pattern Scan"}
              </Text>
            </Pressable>

            {localError ? (
              <View className="mt-4 rounded-2xl border border-hairline bg-amber-light p-3">
                <Text className="text-sm font-medium text-text-primary">{localError}</Text>
              </View>
            ) : null}

            {scan.isError ? (
              <View className="mt-4 rounded-2xl border border-red-200 bg-red-50 p-3">
                <Text className="text-sm font-medium text-red-600">
                  {getQueryErrorMessage(scan.error)}
                </Text>
              </View>
            ) : null}

            {displayReport ? (
              <View className="mt-8">
                <ReportSummary report={displayReport} />
                <AgentReportChat agentType="fraud" report={displayReport} accent="amber" />
              </View>
            ) : latest.isLoading ? (
              <View className="mt-8">
                <LoadingState label="Loading previous scans…" />
              </View>
            ) : null}

            <Text className="mt-8 text-sm font-bold uppercase tracking-wider text-text-secondary">
              Pattern flags
            </Text>

            {displayReport && displayReport.findings.length > 0 ? (
              <View className="mt-4 gap-3">
                {displayReport.findings.map((f) => (
                  <FindingCard key={f.id} finding={f} />
                ))}
              </View>
            ) : displayReport ? (
              <View className="mt-4">
                <EmptyState message="No suspicious prescription or insurance patterns detected in this scope." />
              </View>
            ) : (
              <View className="mt-4 rounded-2xl border border-hairline bg-surface-muted p-5">
                <Text className="text-center text-sm text-text-muted">
                  Run a scan to check for doctor shopping, early refills, duplicate Rx across
                  providers, controlled-substance sourcing, and insurance inconsistencies.
                </Text>
              </View>
            )}

            <View className="mt-8 rounded-2xl border border-gray-200 bg-gray-50 p-4">
              <Text className="text-xs font-semibold uppercase tracking-wider text-text-muted">
                Privacy-preserving analytics
              </Text>
              <Text className="mt-2 text-xs leading-5 text-text-muted">
                Vault records are decrypted on your device. Only structured metadata — drug names,
                dates, providers, and insurance fields — is sent for analysis. Raw PDFs and full
                clinical narratives never leave your vault. Results feed the Consent Registry fraud
                auditor and Health Brain alert graph.
              </Text>
            </View>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function ScopeChip({
  label,
  active,
  onPress,
  disabled,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      className={`flex-1 items-center rounded-full border py-2.5 active:opacity-90 ${
        active ? "border-amber bg-amber-light" : "border-hairline bg-white"
      } ${disabled ? "opacity-40" : ""}`}
    >
      <Text
        className={`text-xs font-semibold ${active ? "text-amber" : "text-text-muted"}`}
      >
        {label}
      </Text>
    </Pressable>
  );
}
