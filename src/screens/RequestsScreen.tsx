import { Ionicons } from "@expo/vector-icons";
import { useState } from "react";
import { Text, TouchableOpacity, View } from "react-native";

import { AccessRequestListItem } from "@/components/AccessRequestListItem";
import { ErrorState, LoadingState } from "@/components/QueryStates";
import { getQueryErrorMessage } from "@/lib/errors";
import { ScreenShell } from "@/components/ScreenShell";
import { SectionHeader } from "@/components/SectionHeader";
import { colors } from "@/constants/theme";
import {
  useDecideRequest,
  useGenerateRequest,
  usePendingRequests,
} from "@/hooks/useHealthData";
import { RequestDetailView } from "@/src/screens/RequestDetailView";

export default function RequestsScreen() {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [decideError, setDecideError] = useState<string | null>(null);
  const requests = usePendingRequests();
  const decide = useDecideRequest();
  const generate = useGenerateRequest();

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

  const count = requests.data?.length ?? 0;

  return (
    <ScreenShell>
      <SectionHeader
        title="Access Requests"
        subtitle={`${count} pending review`}
      />

      <TouchableOpacity
        activeOpacity={0.85}
        onPress={() => generate.mutate()}
        disabled={generate.isPending}
        className="mb-4 flex-row items-center justify-center gap-2 rounded-2xl border border-accent/20 bg-accent-light py-3"
      >
        <Ionicons name="add-circle-outline" size={18} color={colors.accentDeep} />
        <Text className="text-sm font-bold text-accent-deep">
          {generate.isPending ? "Generating…" : "Simulate incoming request"}
        </Text>
      </TouchableOpacity>

      {requests.isLoading ? (
        <LoadingState label="Loading requests…" />
      ) : requests.isError ? (
        <ErrorState
          message={getQueryErrorMessage(requests.error)}
          onRetry={() => requests.refetch()}
        />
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
        <View className="items-center rounded-2xl border border-hairline bg-surface-muted px-6 py-10">
          <View className="h-12 w-12 items-center justify-center rounded-full bg-accent-light">
            <Ionicons name="shield-checkmark-outline" size={24} color={colors.accentDeep} />
          </View>
          <Text className="mt-3 text-center text-sm font-semibold text-text-primary">
            No pending access requests
          </Text>
          <Text className="mt-1 text-center text-sm text-text-muted">
            When a hospital, pharmacy, or insurer requests your data, it appears
            here for your approval. Use the button above to simulate one.
          </Text>
        </View>
      )}
    </ScreenShell>
  );
}
