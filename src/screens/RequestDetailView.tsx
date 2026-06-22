import { Ionicons } from "@expo/vector-icons";
import { useState } from "react";
import {
  ActivityIndicator,
  LayoutAnimation,
  Platform,
  Text,
  TouchableOpacity,
  UIManager,
  View,
} from "react-native";

import { ScreenShell } from "@/components/ScreenShell";
import { colors } from "@/constants/theme";
import type { AccessRequest, RequestStatus } from "@/lib/models";

if (
  Platform.OS === "android" &&
  UIManager.setLayoutAnimationEnabledExperimental
) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

/** Access Request detail with cryptographic verification and signing ceremony. */
export function RequestDetailView({
  request,
  onBack,
  onDecide,
  deciding = false,
  decideError,
}: {
  request: AccessRequest;
  onBack: () => void;
  onDecide?: (decision: RequestStatus) => void;
  deciding?: boolean;
  decideError?: string | null;
}) {
  const [signPhase, setSignPhase] = useState<"idle" | "signing">("idle");

  const handleAction = (decision: RequestStatus) => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    if (decision === "approved") {
      setSignPhase("signing");
    }
    if (onDecide) onDecide(decision);
    else onBack();
  };

  const entitySigOk = request.signatureVerified && request.verified;
  const payloadPreview = request.payloadHash?.slice(0, 12) ?? "—";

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
        <View className="h-10 w-10" />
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
          {entitySigOk ? (
            <View className="flex-row items-center gap-1 rounded-full bg-success-light px-2.5 py-1">
              <Ionicons name="shield-checkmark" size={14} color={colors.success} />
              <Text className="text-xs font-semibold text-success">Entity Signed</Text>
            </View>
          ) : (
            <View className="flex-row items-center gap-1 rounded-full bg-amber-light px-2.5 py-1">
              <Ionicons name="warning-outline" size={14} color={colors.amber} />
              <Text className="text-xs font-semibold text-amber">Unverified</Text>
            </View>
          )}
        </View>
      </View>

      {/* Cryptographic request envelope */}
      <View className="mt-4 rounded-2xl border border-accent/20 bg-accent-light/40 p-4">
        <View className="flex-row items-center gap-2">
          <Ionicons name="finger-print-outline" size={16} color={colors.accentDeep} />
          <Text className="text-sm font-bold text-accent-deep">
            Signed Request Envelope
          </Text>
        </View>
        <View className="mt-3 gap-2">
          <View className="flex-row justify-between">
            <Text className="text-xs text-text-muted">Algorithm</Text>
            <Text className="text-xs font-semibold text-text-primary">Ed25519</Text>
          </View>
          <View className="flex-row justify-between">
            <Text className="text-xs text-text-muted">Payload hash</Text>
            <Text className="font-mono text-xs font-semibold text-text-primary">
              {payloadPreview}…
            </Text>
          </View>
          <View className="flex-row justify-between">
            <Text className="text-xs text-text-muted">Requester signature</Text>
            <Text className="text-xs font-semibold text-text-primary">
              {request.requesterSignature ? "Present" : "Missing"}
            </Text>
          </View>
        </View>
        <Text className="mt-3 text-xs leading-5 text-text-secondary">
          {entitySigOk
            ? "This request was digitally signed by the registered entity. Your approval requires a separate patient signature before any data is released."
            : "This request could not be verified against a registered entity key. Reject unless you trust the source."}
        </Text>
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

      {decideError ? (
        <View className="mt-4 rounded-2xl border border-red-200 bg-red-50 p-3">
          <Text className="text-sm font-medium text-red-600">{decideError}</Text>
        </View>
      ) : null}

      {signPhase === "signing" && deciding ? (
        <View className="mt-5 items-center rounded-2xl border border-accent/25 bg-accent-light/50 p-5">
          <ActivityIndicator size="small" color={colors.accent} />
          <Text className="mt-3 text-sm font-semibold text-accent-deep">
            Signing authorization with your private key…
          </Text>
          <Text className="mt-1 text-xs text-text-muted">
            Ed25519 · on-device · never leaves this phone
          </Text>
        </View>
      ) : null}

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
          disabled={deciding || !entitySigOk}
          onPress={() => handleAction("approved")}
          className={`flex-1 flex-row items-center justify-center gap-2 rounded-2xl py-4 ${
            entitySigOk ? "bg-accent" : "bg-accent/40"
          }`}
        >
          {deciding ? (
            <ActivityIndicator size="small" color="#FFFFFF" />
          ) : (
            <Ionicons name="finger-print-outline" size={18} color="#FFFFFF" />
          )}
          <Text className="text-sm font-bold text-white">
            {deciding ? "Signing…" : "Sign & Approve"}
          </Text>
        </TouchableOpacity>
      </View>

      {!entitySigOk ? (
        <Text className="mt-2 text-center text-xs text-amber-700">
          Approval is blocked until the entity signature verifies.
        </Text>
      ) : null}
    </ScreenShell>
  );
}
