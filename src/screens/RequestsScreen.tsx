import { useState } from "react";
import { View } from "react-native";

import { AccessRequestListItem } from "@/components/AccessRequestListItem";
import { EmptyState, ErrorState, LoadingState } from "@/components/QueryStates";
import { ScreenShell } from "@/components/ScreenShell";
import { SectionHeader } from "@/components/SectionHeader";
import { useDecideRequest, usePendingRequests } from "@/hooks/useHealthData";
import { RequestDetailView } from "@/src/screens/RequestDetailView";

export default function RequestsScreen() {
  const [selectedId, setSelectedId] = useState<string | null>(null);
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

  const count = requests.data?.length ?? 0;

  return (
    <ScreenShell>
      <SectionHeader
        title="Access Requests"
        subtitle={`${count} pending review`}
      />

      {requests.isLoading ? (
        <LoadingState label="Loading requests…" />
      ) : requests.isError ? (
        <ErrorState onRetry={() => requests.refetch()} />
      ) : count > 0 ? (
        <View className="gap-3">
          {requests.data!.map((req) => (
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
      ) : (
        <EmptyState message="No pending access requests right now." />
      )}
    </ScreenShell>
  );
}
