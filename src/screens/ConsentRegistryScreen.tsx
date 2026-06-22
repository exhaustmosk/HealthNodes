import { Ionicons } from "@expo/vector-icons";
import { useState } from "react";
import {
  LayoutAnimation,
  Platform,
  ScrollView,
  Text,
  TouchableOpacity,
  UIManager,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { EmptyState, LoadingState } from "@/components/QueryStates";
import { colors } from "@/constants/theme";
import {
  useActiveConsents,
  useOpenAccessSession,
  useProfile,
  useRevokeConsent,
  useSecurityLogs,
  useSnapshotStats,
  useVerifyConsent,
  type AccessSessionResult,
} from "@/hooks/useHealthData";

if (
  Platform.OS === "android" &&
  UIManager.setLayoutAnimationEnabledExperimental
) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

type ConsentRegistryScreenProps = {
  onBack?: () => void;
};

export default function ConsentRegistryScreen({
  onBack,
}: ConsentRegistryScreenProps) {
  const consents = useActiveConsents();
  const logs = useSecurityLogs();
  const stats = useSnapshotStats();
  const profile = useProfile();
  const revoke = useRevokeConsent();
  const verify = useVerifyConsent();
  const accessSession = useOpenAccessSession();
  const [verifyResult, setVerifyResult] = useState<Record<string, boolean>>({});
  const [session, setSession] = useState<AccessSessionResult | null>(null);
  const [sessionError, setSessionError] = useState<string | null>(null);

  const tokens = consents.data ?? [];
  const securityLogs = logs.data ?? [];
  const anomalies = stats.data?.alerts ?? 0;
  const keyFingerprint = profile.data?.keyFingerprint ?? "—";

  const revokeAccess = (id: string) => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    revoke.mutate(id);
  };

  const verifySignature = (id: string) => {
    verify.mutate(id, {
      onSuccess: (valid) => setVerifyResult((prev) => ({ ...prev, [id]: valid })),
    });
  };

  const openSession = (id: string) => {
    setSessionError(null);
    accessSession.mutate(id, {
      onSuccess: (result) => setSession(result),
      onError: (e) =>
        setSessionError(e instanceof Error ? e.message : "Could not open access session."),
    });
  };

  return (
    <SafeAreaView className="flex-1 bg-white" edges={["top", "left", "right"]}>
      <ScrollView
        contentContainerClassName="px-6 pb-10 pt-4"
        showsVerticalScrollIndicator={false}
      >
        {onBack ? (
          <TouchableOpacity
            activeOpacity={0.7}
            onPress={onBack}
            className="mb-4 h-10 w-10 items-center justify-center rounded-full border border-gray-200 bg-white"
          >
            <Ionicons name="arrow-back" size={20} color={colors.textPrimary} />
          </TouchableOpacity>
        ) : null}

        <Text className="text-2xl font-bold text-text-primary">
          Consent Registry
        </Text>
        <Text className="mt-1 text-sm text-text-muted">
          Cryptographic data gates & security audit trail
        </Text>

        {/* Section 1 — Active Authorization Keys */}
        <Text className="mt-8 text-sm font-bold uppercase tracking-wider text-text-secondary">
          🛡️ Active Authorization Keys
        </Text>

        {consents.isLoading ? (
          <LoadingState label="Loading active keys…" />
        ) : tokens.length > 0 ? (
          <View className="mt-4 gap-3">
            {tokens.map((token) => (
              <View
                key={token.id}
                className="rounded-3xl border border-gray-200 bg-white p-5"
              >
                <View className="flex-row items-start">
                  <View className="flex-1 pr-3">
                    <Text className="text-base font-bold text-text-primary">
                      {token.grantee}
                    </Text>
                    <Text className="mt-1 text-sm text-text-muted">
                      Scope: {token.scope || "—"} | Expires: {token.expiresLabel}
                    </Text>
                    <View className="mt-2 flex-row flex-wrap items-center gap-2">
                      <View className="flex-row items-center gap-1">
                        <View className="h-2 w-2 rounded-full bg-accent" />
                        <Text className="text-xs font-medium text-accent">Active</Text>
                      </View>
                      {token.signatureVerified ? (
                        <View className="flex-row items-center gap-1 rounded-full bg-success-light px-2 py-0.5">
                          <Ionicons name="finger-print" size={12} color={colors.success} />
                          <Text className="text-[10px] font-semibold text-success">
                            Patient Signed
                          </Text>
                        </View>
                      ) : null}
                    </View>
                    {token.payloadHash ? (
                      <Text className="mt-2 font-mono text-[10px] text-text-muted">
                        Sig hash {token.payloadHash.slice(0, 16)}… · {token.signatureAlgorithm}
                      </Text>
                    ) : null}
                    {token.recordKeyGrants.length > 0 ? (
                      <Text className="mt-1 text-xs font-medium text-accent">
                        {token.recordKeyGrants.length} record key grant
                        {token.recordKeyGrants.length !== 1 ? "s" : ""} issued (E2EE)
                      </Text>
                    ) : null}
                    {verifyResult[token.id] !== undefined ? (
                      <Text
                        className={`mt-1 text-xs font-semibold ${
                          verifyResult[token.id] ? "text-success" : "text-red-500"
                        }`}
                      >
                        {verifyResult[token.id]
                          ? "Signature verified against your public key"
                          : "Signature verification failed"}
                      </Text>
                    ) : null}
                  </View>
                </View>
                <View className="mt-4 flex-row gap-2">
                  {token.recordKeyGrants.length > 0 ? (
                    <TouchableOpacity
                      activeOpacity={0.75}
                      onPress={() => openSession(token.id)}
                      disabled={accessSession.isPending}
                      className="flex-1 items-center rounded-xl border border-accent bg-accent py-2.5"
                    >
                      <Text className="text-xs font-bold text-white">
                        {accessSession.isPending ? "Decrypting…" : "Open Access Session"}
                      </Text>
                    </TouchableOpacity>
                  ) : null}
                  <TouchableOpacity
                    activeOpacity={0.75}
                    onPress={() => verifySignature(token.id)}
                    disabled={verify.isPending}
                    className="flex-1 items-center rounded-xl border border-accent/25 bg-accent-light py-2.5"
                  >
                    <Text className="text-xs font-bold text-accent-deep">
                      {verify.isPending ? "Verifying…" : "Verify Signature"}
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    activeOpacity={0.75}
                    onPress={() => revokeAccess(token.id)}
                    disabled={revoke.isPending}
                    className="flex-1 items-center rounded-xl py-2.5"
                  >
                    <Text className="text-xs font-bold text-red-500">Revoke</Text>
                  </TouchableOpacity>
                </View>
              </View>
            ))}
          </View>
        ) : (
          <View className="mt-4">
            <View className="rounded-3xl border border-gray-200 bg-gray-50 p-5">
              <View className="flex-row items-center gap-2">
                <Ionicons name="shield-checkmark" size={20} color={colors.accent} />
                <Text className="text-sm font-semibold text-text-secondary">
                  No active keys — all access tokens are revoked or expired.
                </Text>
              </View>
            </View>
          </View>
        )}

        {sessionError ? (
          <View className="mt-4 rounded-2xl border border-red-200 bg-red-50 p-3">
            <Text className="text-sm font-medium text-red-600">{sessionError}</Text>
          </View>
        ) : null}

        {session ? (
          <View className="mt-6 rounded-3xl border border-accent/30 bg-accent-light/30 p-5">
            <View className="flex-row items-center justify-between">
              <Text className="text-base font-bold text-accent-deep">
                Grantee Access Session
              </Text>
              <TouchableOpacity onPress={() => setSession(null)} activeOpacity={0.7}>
                <Ionicons name="close" size={20} color={colors.accentDeep} />
              </TouchableOpacity>
            </View>
            <Text className="mt-1 text-xs text-text-muted">
              Simulated decrypt for {session.entityName} · scopes:{" "}
              {session.scopes.join(", ")}
            </Text>
            <View className="mt-4 gap-3">
              {session.records.map((rec) => (
                <View
                  key={rec.recordId}
                  className="rounded-2xl border border-hairline bg-white p-4"
                >
                  <Text className="text-sm font-semibold text-text-primary">{rec.title}</Text>
                  <Text className="mt-0.5 text-xs text-text-secondary">{rec.subtitle}</Text>
                  <Text className="mt-1 text-[10px] text-text-muted">
                    {rec.provider} · {rec.date}
                    {rec.hasDocument ? " · document attached" : ""}
                  </Text>
                  {rec.summary ? (
                    <Text className="mt-2 text-xs leading-5 text-text-secondary">
                      {rec.summary}
                    </Text>
                  ) : null}
                </View>
              ))}
            </View>
          </View>
        ) : null}

        {/* Section 2 — AI Fraud & Guardrail Auditor */}
        <Text className="mt-10 text-sm font-bold uppercase tracking-wider text-text-secondary">
          🔍 AI Fraud & Guardrail Auditor
        </Text>

        {logs.isLoading ? (
          <LoadingState label="Loading audit trail…" />
        ) : securityLogs.length > 0 ? (
          <View className="mt-4 rounded-3xl border border-gray-200 bg-white p-5">
            {securityLogs.map((log, index) => (
              <View key={log.id} className="flex-row">
                <View className="mr-4 items-center">
                  <View className="h-9 w-9 items-center justify-center rounded-xl bg-accent-light">
                    <Ionicons name={log.icon} size={16} color={colors.accentDeep} />
                  </View>
                  {index < securityLogs.length - 1 ? (
                    <View className="mt-1 w-px flex-1 bg-gray-200" />
                  ) : null}
                </View>

                <View className={`flex-1 ${index < securityLogs.length - 1 ? "pb-6" : "pb-1"}`}>
                  <Text className="text-[11px] font-medium text-text-muted">
                    {log.time}
                  </Text>
                  <Text className="mt-1 text-sm leading-5 text-text-primary">
                    {log.message}
                  </Text>
                </View>
              </View>
            ))}
          </View>
        ) : (
          <View className="mt-4">
            <EmptyState message="No security events recorded yet." />
          </View>
        )}

        {/* Guardrail status summary */}
        <View className="mt-5 flex-row gap-3">
          <View className="flex-1 rounded-2xl border border-gray-200 bg-gray-50 px-4 py-3">
            <Text className="text-xs text-text-muted">Anomalies</Text>
            <Text
              className={`mt-0.5 text-xl font-bold ${
                anomalies > 0 ? "text-red-500" : "text-accent"
              }`}
            >
              {anomalies}
            </Text>
          </View>
          <View className="flex-1 rounded-2xl border border-gray-200 bg-gray-50 px-4 py-3">
            <Text className="text-xs text-text-muted">Signing Key</Text>
            <Text className="mt-0.5 font-mono text-sm font-bold text-accent">
              {keyFingerprint.slice(0, 8)}…
            </Text>
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
