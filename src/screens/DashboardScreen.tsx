import { useState } from "react";
import { Text, View } from "react-native";

import { AccessRequestListItem } from "@/components/AccessRequestListItem";
import { EmptyState, ErrorState, LoadingState } from "@/components/QueryStates";
import { getQueryErrorMessage } from "@/lib/errors";
import { QuickStatsRow } from "@/components/QuickStatsRow";
import { ScreenShell } from "@/components/ScreenShell";
import { SectionHeader } from "@/components/SectionHeader";
import { SnapshotGrid } from "@/components/SnapshotGrid";
import { VaultHeroCard } from "@/components/VaultHeroCard";
import {
  useDecideRequest,
  usePendingRequests,
  useProfile,
  useSnapshotStats,
} from "@/hooks/useHealthData";
import { RequestDetailView } from "@/src/screens/RequestDetailView";

export default function DashboardScreen() {
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const profile = useProfile();
  const stats = useSnapshotStats();
  const requests = usePendingRequests();
  const decide = useDecideRequest();

  const selected = requests.data?.find((r) => r.id === selectedId);

  if (selected) {
    return (
      <RequestDetailView
        request={selected}
        onBack={() => setSelectedId(null)}
        deciding={decide.isPending}
        onDecide={(decision) =>
          decide.mutate(
            { request: selected, decision },
            { onSuccess: () => setSelectedId(null) },
          )
        }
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
      <View className="pt-2">
        <Text className="text-2xl font-bold text-text-primary">
          {profile.data?.greeting ?? "Welcome"},{" "}
          {profile.data?.fullName ?? "there"}
        </Text>
        <Text className="mt-1 text-sm text-text-secondary">
          You are in control of your health data.
        </Text>
      </View>

      <View className="mt-6">
        <VaultHeroCard />
      </View>

      <View className="mt-4">
        <QuickStatsRow
          records={stats.data ? String(stats.data.records) : "—"}
          permissions={stats.data ? String(stats.data.permissions) : "—"}
          security={stats.data ? `${stats.data.securityScore}%` : "—"}
        />
      </View>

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
