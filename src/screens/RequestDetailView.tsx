import { Ionicons } from "@expo/vector-icons";
import { ActivityIndicator, LayoutAnimation, Platform, Text, TouchableOpacity, UIManager, View } from "react-native";

import { ScreenShell } from "@/components/ScreenShell";
import { colors } from "@/constants/theme";
import type { AccessRequest, RequestStatus } from "@/lib/models";

if (
  Platform.OS === "android" &&
  UIManager.setLayoutAnimationEnabledExperimental
) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

/** Access Request detail — matches SovereignRx detail screen. */
export function RequestDetailView({
  request,
  onBack,
  onDecide,
  deciding = false,
}: {
  request: AccessRequest;
  onBack: () => void;
  onDecide?: (decision: RequestStatus) => void;
  deciding?: boolean;
}) {
  const handleAction = (decision: RequestStatus) => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    if (onDecide) onDecide(decision);
    else onBack();
  };

  return (
    <ScreenShell>
      <View className="flex-row items-center justify-between pt-2">
        <TouchableOpacity
          activeOpacity={0.7}
          onPress={onBack}
          className="h-10 w-10 items-center justify-center rounded-full bg-surface"
        >
          <Ionicons name="arrow-back" size={20} color={colors.textPrimary} />
        </TouchableOpacity>
        <Text className="text-base font-bold text-text-primary">
          Access Request
        </Text>
        <TouchableOpacity
          activeOpacity={0.7}
          className="h-10 w-10 items-center justify-center rounded-full bg-surface"
        >
          <Ionicons
            name="ellipsis-horizontal"
            size={20}
            color={colors.textSecondary}
          />
        </TouchableOpacity>
      </View>

      <View className="mt-6 rounded-3xl border border-hairline bg-surface p-5">
        <View className="flex-row items-start justify-between">
          <View className="flex-1">
            <Text className="text-xl font-bold text-text-primary">
              {request.entity}
            </Text>
            <Text className="mt-1 text-sm text-text-secondary">
              {request.doctor}
            </Text>
            <Text className="mt-1 text-xs text-text-muted">
              {request.requestedDate}
            </Text>
          </View>
          {request.verified ? (
            <View className="flex-row items-center gap-1 rounded-full bg-success-light px-2.5 py-1">
              <Ionicons name="checkmark-circle" size={14} color={colors.success} />
              <Text className="text-xs font-semibold text-success">Verified</Text>
            </View>
          ) : null}
        </View>
      </View>

      <View className="mt-5">
        <Text className="text-xs font-semibold uppercase tracking-wider text-text-muted">
          Purpose
        </Text>
        <Text className="mt-1.5 text-base font-medium text-text-primary">
          {request.purpose}
        </Text>
      </View>

      <View className="mt-5">
        <Text className="text-xs font-semibold uppercase tracking-wider text-text-muted">
          Requested Data
        </Text>
        <View className="mt-2 flex-row flex-wrap gap-2">
          {request.requestedNodes.map((node) => (
            <View
              key={node}
              className="rounded-full bg-accent-light px-3 py-1.5"
            >
              <Text className="text-sm font-medium text-accent-deep">{node}</Text>
            </View>
          ))}
        </View>
      </View>

      <View className="mt-4">
        <Text className="text-xs font-semibold uppercase tracking-wider text-text-muted">
          Not Requested
        </Text>
        <View className="mt-2 flex-row flex-wrap gap-2">
          {request.notRequestedNodes.map((node) => (
            <View
              key={node}
              className="rounded-full bg-surface-muted px-3 py-1.5"
            >
              <Text className="text-sm text-text-muted">{node}</Text>
            </View>
          ))}
        </View>
      </View>

      <View className="mt-5 flex-row gap-3">
        <View className="flex-1 rounded-2xl border border-hairline bg-surface p-4">
          <Text className="text-xs text-text-muted">Access Duration</Text>
          <Text className="mt-1 text-base font-bold text-text-primary">
            {request.accessDuration}
          </Text>
        </View>
        <View className="flex-1 rounded-2xl border border-hairline bg-surface p-4">
          <Text className="text-xs text-text-muted">Risk Score</Text>
          <Text className="mt-1 text-base font-bold text-success">
            {request.riskScore}
          </Text>
        </View>
      </View>

      <View className="mt-5 rounded-3xl border border-accent/15 bg-accent-light/50 p-4">
        <View className="mb-2 flex-row items-center gap-2">
          <Ionicons name="sparkles" size={16} color={colors.accentDeep} />
          <Text className="text-sm font-bold text-accent-deep">
            AI Gatekeeper Analysis
          </Text>
        </View>
        <Text className="text-sm leading-5 text-text-secondary">
          {request.aiSummary}
        </Text>
      </View>

      <View className="mt-6 flex-row gap-3">
        <TouchableOpacity
          activeOpacity={0.75}
          disabled={deciding}
          onPress={() => handleAction("rejected")}
          className="flex-1 items-center justify-center rounded-2xl border border-hairline bg-surface py-4"
        >
          <Text className="text-sm font-semibold text-text-secondary">Reject</Text>
        </TouchableOpacity>

        <TouchableOpacity
          activeOpacity={0.85}
          disabled={deciding}
          onPress={() => handleAction("approved")}
          className="flex-1 flex-row items-center justify-center gap-2 rounded-2xl bg-accent py-4"
        >
          {deciding ? <ActivityIndicator size="small" color="#FFFFFF" /> : null}
          <Text className="text-sm font-bold text-white">Approve Access</Text>
        </TouchableOpacity>
      </View>
    </ScreenShell>
  );
}
