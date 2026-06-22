import { Link, useRouter, type Href } from "expo-router";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { AccessRequestListItem } from "@/components/AccessRequestListItem";
import { EmptyState, ErrorState, LoadingState } from "@/components/QueryStates";
import { getQueryErrorMessage } from "@/lib/errors";
import { ScreenShell } from "@/components/ScreenShell";
import { SectionHeader } from "@/components/SectionHeader";
import { SnapshotGrid } from "@/components/SnapshotGrid";
import { VaultHeroCard } from "@/components/VaultHeroCard";
import { colors } from "@/constants/theme";
import {
  useDecideRequest,
  usePendingRequests,
  useProfile,
  useSnapshotStats,
} from "@/hooks/useHealthData";
import { RequestDetailView } from "@/src/screens/RequestDetailView";

export default function DashboardScreen() {
  const router = useRouter();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [decideError, setDecideError] = useState<string | null>(null);

  const profile = useProfile();
  const stats = useSnapshotStats();
  const requests = usePendingRequests();
  const decide = useDecideRequest();

  const selected = requests.data?.find((r) => r.id === selectedId);

  if (selected) {
    return (
      <RequestDetailView
        request={selected}
        onBack={() => {
          setSelectedId(null);
          setDecideError(null);
        }}
        deciding={decide.isPending}
        decideError={decideError}
        onDecide={(decision) => {
          setDecideError(null);
          decide.mutate(
            { request: selected, decision },
            {
              onSuccess: () => setSelectedId(null),
              onError: (e) => setDecideError(getQueryErrorMessage(e)),
            },
          );
        }}
      />
    );
  }

  const snapshot = [
    {
      id: "records",
      label: "Records",
      value: stats.data ? String(stats.data.records) : "—",
      icon: "folder-outline" as const,
      tint: "#38BDF8",
    },
    {
      id: "permissions",
      label: "Permissions",
      value: stats.data ? String(stats.data.permissions) : "—",
      icon: "key-outline" as const,
      tint: "#38BDF8",
    },
    {
      id: "security",
      label: "Security",
      value: stats.data ? `${stats.data.securityScore}%` : "—",
      icon: "shield-checkmark-outline" as const,
      tint: "#38BDF8",
    },
    {
      id: "risk",
      label: "Risk Alert",
      value: stats.data ? (stats.data.alerts > 0 ? String(stats.data.alerts) : "None") : "—",
      icon: "alert-circle-outline" as const,
      tint: stats.data && stats.data.alerts > 0 ? "#EF4444" : "#D97706",
    },
  ];

  return (
    <ScreenShell>
      <View className="flex-row items-start justify-between pt-2">
        <View className="flex-1 pr-3">
          <Text className="text-2xl font-bold text-text-primary">
            {profile.data?.greeting ?? "Welcome"},{" "}
            {profile.data?.fullName ?? "there"}
          </Text>
          <Text className="mt-1 text-sm text-text-secondary">
            You are in control of your health data.
          </Text>
        </View>
        <Pressable
          onPress={() => router.push("/profile")}
          hitSlop={8}
          className="h-11 w-11 items-center justify-center rounded-full bg-accent-light active:opacity-80"
          accessibilityRole="button"
          accessibilityLabel="Open profile"
        >
          <Ionicons name="person-outline" size={22} color={colors.accentDeep} />
        </Pressable>
      </View>

      <View className="mt-6">
        <VaultHeroCard />
      </View>

      <Link href="/safety" asChild>
        <Pressable
          android_ripple={{ color: "rgba(13, 148, 136, 0.12)" }}
          className="mt-4 w-full flex-row items-center gap-4 rounded-2xl border border-accent/25 bg-accent-light/40 p-4 active:opacity-90"
        >
          <View className="h-12 w-12 items-center justify-center rounded-xl bg-accent">
            <Ionicons name="medkit" size={22} color="#FFFFFF" />
          </View>
          <View className="flex-1">
            <Text className="text-base font-bold text-accent-deep">Clinical Safety Agent</Text>
            <Text className="mt-0.5 text-xs leading-5 text-text-secondary">
              Scan authorized prescriptions for interactions, duplicates, and allergy conflicts
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={20} color={colors.accentDeep} />
        </Pressable>
      </Link>

      <Link href={"/fraud" as Href} asChild>
        <Pressable
          android_ripple={{ color: "rgba(180, 83, 9, 0.12)" }}
          className="mt-3 w-full flex-row items-center gap-4 rounded-2xl border border-hairline bg-amber-light/60 p-4 active:opacity-90"
        >
          <View className="h-12 w-12 items-center justify-center rounded-xl bg-amber">
            <Ionicons name="eye" size={22} color="#FFFFFF" />
          </View>
          <View className="flex-1">
            <Text className="text-base font-bold text-text-primary">Fraud Pattern Daemon</Text>
            <Text className="mt-0.5 text-xs leading-5 text-text-secondary">
              Detect doctor shopping, refill anomalies, duplicate Rx, and insurance fraud patterns
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={20} color={colors.amber} />
        </Pressable>
      </Link>

      <View className="mt-8">
        <SectionHeader title="Recent Access Requests" action="See all" />
        {requests.isLoading ? (
          <LoadingState label="Loading requests…" />
        ) : requests.isError ? (
          <ErrorState
            message={getQueryErrorMessage(requests.error)}
            onRetry={() => requests.refetch()}
          />
        ) : requests.data && requests.data.length > 0 ? (
          <View className="gap-3">
            {requests.data.map((req) => (
              <AccessRequestListItem
                key={req.id}
                entity={req.entity}
                time={req.requestedAt}
                department={req.department}
                nodes={req.requestedNodes}
                onPress={() => setSelectedId(req.id)}
              />
            ))}
          </View>
        ) : (
          <EmptyState message="No pending access requests." />
        )}
      </View>

      <View className="mt-8">
        <SectionHeader title="Health Snapshot" />
        <SnapshotGrid items={snapshot} />
      </View>
    </ScreenShell>
  );
}
