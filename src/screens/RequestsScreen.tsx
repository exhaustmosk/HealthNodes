import { useState } from "react";
import { View } from "react-native";

import { AccessRequestListItem } from "@/components/AccessRequestListItem";
import { ScreenShell } from "@/components/ScreenShell";
import { SectionHeader } from "@/components/SectionHeader";
import { MOCK_ACCESS_REQUESTS } from "@/constants/mockData";
import { RequestDetailView } from "@/src/screens/RequestDetailView";

export default function RequestsScreen() {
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
      <SectionHeader
        title="Access Requests"
        subtitle={`${MOCK_ACCESS_REQUESTS.length} pending review`}
      />

      <View className="gap-3">
        {MOCK_ACCESS_REQUESTS.map((req) => (
          <AccessRequestListItem
            key={req.id}
            entity={req.entity}
            time={req.requestedAt}
            department={`${req.doctor} · ${req.department}`}
            nodes={req.requestedNodes}
            onPress={() => setSelectedId(req.id)}
          />
        ))}
      </View>
    </ScreenShell>
  );
}
