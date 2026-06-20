import { Ionicons } from "@expo/vector-icons";
import { useState } from "react";
import { Text, TouchableOpacity, View } from "react-native";

import { AccessRequestListItem } from "@/components/AccessRequestListItem";
import { QuickStatsRow } from "@/components/QuickStatsRow";
import { ScreenShell } from "@/components/ScreenShell";
import { SectionHeader } from "@/components/SectionHeader";
import { SnapshotGrid } from "@/components/SnapshotGrid";
import { VaultHeroCard } from "@/components/VaultHeroCard";
import {
  MOCK_ACCESS_REQUESTS,
  MOCK_SNAPSHOT,
  MOCK_USER,
} from "@/constants/mockData";
import { RequestDetailView } from "@/src/screens/RequestDetailView";

export default function DashboardScreen() {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = MOCK_ACCESS_REQUESTS.find((r) => r.id === selectedId);

  if (selected) {
    return (
      <RequestDetailView
        request={selected}
        onBack={() => setSelectedId(null)}
      />
    );
  }

  return (
    <ScreenShell>
      <View className="pt-2">
        <Text className="text-2xl font-bold text-text-primary">
          {MOCK_USER.greeting}, {MOCK_USER.name}
        </Text>
        <Text className="mt-1 text-sm text-text-secondary">
          You are in control of your health data.
        </Text>
      </View>

      <View className="mt-6">
        <VaultHeroCard />
      </View>

      <View className="mt-4">
        <QuickStatsRow />
      </View>

      <View className="mt-8">
        <SectionHeader title="Recent Access Requests" action="See all" />
        <View className="gap-3">
          {MOCK_ACCESS_REQUESTS.map((req) => (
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
      </View>

      <View className="mt-8">
        <SectionHeader title="Health Snapshot" />
        <SnapshotGrid items={MOCK_SNAPSHOT} />
      </View>
    </ScreenShell>
  );
}
