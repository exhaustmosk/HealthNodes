import { Ionicons } from "@expo/vector-icons";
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
  useProfile,
  useRevokeConsent,
  useSecurityLogs,
  useSnapshotStats,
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

  const tokens = consents.data ?? [];
  const securityLogs = logs.data ?? [];
  const anomalies = stats.data?.alerts ?? 0;
  const keyStatus =
    profile.data && profile.data.securityScore >= 90 ? "Secure" : "Review";

  const revokeAccess = (id: string) => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    revoke.mutate(id);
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
                className="flex-row items-center rounded-3xl border border-gray-200 bg-white p-5"
              >
                <View className="flex-1 pr-3">
                  <Text className="text-base font-bold text-text-primary">
                    {token.grantee}
                  </Text>
                  <Text className="mt-1 text-sm text-text-muted">
                    Scope: {token.scope || "—"} | Token Expires: {token.expiresLabel}
                  </Text>
                  <View className="mt-2 flex-row items-center gap-1">
                    <View className="h-2 w-2 rounded-full bg-accent" />
                    <Text className="text-xs font-medium text-accent">Active</Text>
                  </View>
                </View>
                <TouchableOpacity
                  activeOpacity={0.75}
                  onPress={() => revokeAccess(token.id)}
                  disabled={revoke.isPending}
                  className="rounded-xl px-3 py-2"
                >
                  <Text className="text-sm font-bold text-red-500">Revoke Access</Text>
                </TouchableOpacity>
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
            <Text className="text-xs text-text-muted">Key Status</Text>
            <Text className="mt-0.5 text-xl font-bold text-accent">{keyStatus}</Text>
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
