import { ActivityIndicator, Text, TouchableOpacity, View } from "react-native";

import { colors } from "@/constants/theme";

export function LoadingState({ label = "Loading…" }: { label?: string }) {
  return (
    <View className="items-center justify-center py-16">
      <ActivityIndicator size="large" color={colors.accent} />
      <Text className="mt-3 text-sm text-text-muted">{label}</Text>
    </View>
  );
}

export function ErrorState({
  message,
  onRetry,
}: {
  message?: string;
  onRetry?: () => void;
}) {
  return (
    <View className="items-center justify-center rounded-2xl border border-red-200 bg-red-50 p-6">
      <Text className="text-center text-sm font-medium text-red-600">
        {message ?? "Something went wrong loading your data."}
      </Text>
      {onRetry ? (
        <TouchableOpacity
          onPress={onRetry}
          activeOpacity={0.8}
          className="mt-3 rounded-xl bg-accent px-4 py-2"
        >
          <Text className="text-sm font-bold text-white">Retry</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

export function EmptyState({ message }: { message: string }) {
  return (
    <View className="rounded-2xl border border-hairline bg-surface-muted p-6">
      <Text className="text-center text-sm text-text-muted">{message}</Text>
    </View>
  );
}
