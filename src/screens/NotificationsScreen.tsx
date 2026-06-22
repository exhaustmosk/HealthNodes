import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useCallback, useEffect } from "react";
import {
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { EmptyState, ErrorState, LoadingState } from "@/components/QueryStates";
import { colors } from "@/constants/theme";
import {
  useNotifications,
  useMarkNotificationsRead,
} from "@/hooks/useHealthData";
import { getQueryErrorMessage } from "@/lib/errors";
import type { AppNotification, NotificationCategory } from "@/services/notifications";

const CATEGORY_LABELS: Record<NotificationCategory, string> = {
  access_request: "Needs action",
  security: "Security",
  agent: "AI agents",
  activity: "Activity",
};

function NotificationCard({
  item,
  onPress,
}: {
  item: AppNotification;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      className={`mb-3 flex-row gap-3 rounded-2xl border p-4 active:opacity-90 ${
        item.urgent ? "border-red-200 bg-red-50/80" : "border-hairline bg-white"
      }`}
    >
      <View
        className={`h-10 w-10 items-center justify-center rounded-xl ${
          item.urgent ? "bg-red-100" : "bg-accent-light"
        }`}
      >
        <Ionicons
          name={item.icon}
          size={18}
          color={item.urgent ? "#DC2626" : colors.accentDeep}
        />
      </View>
      <View className="flex-1">
        <View className="flex-row items-center justify-between gap-2">
          <Text className="flex-1 text-sm font-semibold text-text-primary">{item.title}</Text>
          <Text className="text-[10px] text-text-muted">{item.time}</Text>
        </View>
        <Text className="mt-1 text-xs leading-5 text-text-secondary">{item.body}</Text>
        {item.href ? (
          <Text className="mt-2 text-[10px] font-semibold text-accent">Tap to open →</Text>
        ) : null}
      </View>
    </Pressable>
  );
}

export default function NotificationsScreen() {
  const router = useRouter();
  const { data, isLoading, isError, error, refetch, isRefetching } = useNotifications();
  const markRead = useMarkNotificationsRead();

  useEffect(() => {
    markRead.mutate();
  }, []);

  const onRefresh = useCallback(() => {
    void refetch();
  }, [refetch]);

  const openItem = (item: AppNotification) => {
    if (item.href) {
      router.push(item.href as never);
    }
  };

  const urgent = data?.filter((n) => n.urgent || n.category === "access_request") ?? [];
  const rest = data?.filter((n) => !n.urgent && n.category !== "access_request") ?? [];

  return (
    <SafeAreaView className="flex-1 bg-canvas" edges={["top", "left", "right"]}>
      <View className="flex-row items-center justify-between px-6 pb-2 pt-2">
        <Pressable
          onPress={() => router.back()}
          hitSlop={8}
          className="h-10 w-10 items-center justify-center rounded-full border border-hairline bg-white active:opacity-80"
        >
          <Ionicons name="arrow-back" size={20} color={colors.textPrimary} />
        </Pressable>
        <Text className="text-lg font-bold text-text-primary">Notifications</Text>
        <View className="h-10 w-10" />
      </View>

      <ScrollView
        contentContainerClassName="px-6 pb-10"
        refreshControl={
          <RefreshControl refreshing={isRefetching} onRefresh={onRefresh} tintColor={colors.accent} />
        }
      >
        <Text className="text-sm text-text-muted">
          Access requests, security alerts, AI agent scans, and vault activity.
        </Text>

        {isLoading ? (
          <View className="mt-8">
            <LoadingState label="Loading notifications…" />
          </View>
        ) : isError ? (
          <View className="mt-8">
            <ErrorState message={getQueryErrorMessage(error)} onRetry={() => refetch()} />
          </View>
        ) : !data?.length ? (
          <View className="mt-8">
            <EmptyState message="You're all caught up — no notifications yet." />
          </View>
        ) : (
          <>
            {urgent.length > 0 ? (
              <View className="mt-6">
                <Text className="text-xs font-bold uppercase tracking-wider text-red-600">
                  {CATEGORY_LABELS.access_request}
                </Text>
                <View className="mt-3">
                  {urgent.map((item) => (
                    <NotificationCard key={item.id} item={item} onPress={() => openItem(item)} />
                  ))}
                </View>
              </View>
            ) : null}

            {rest.length > 0 ? (
              <View className="mt-6">
                <Text className="text-xs font-bold uppercase tracking-wider text-text-muted">
                  Recent
                </Text>
                <View className="mt-3">
                  {rest.map((item) => (
                    <NotificationCard key={item.id} item={item} onPress={() => openItem(item)} />
                  ))}
                </View>
              </View>
            ) : null}
          </>
        )}

        <View className="mt-8 rounded-2xl border border-hairline bg-white p-4">
          <Text className="text-xs font-semibold text-text-primary">Quick links</Text>
          <View className="mt-3 flex-row flex-wrap gap-2">
            <QuickLink label="Requests" icon="key-outline" href="/(tabs)/requests" />
            <QuickLink label="Safety" icon="medkit-outline" href="/safety" />
            <QuickLink label="Fraud scan" icon="eye-outline" href="/fraud" />
            <QuickLink label="Consent" icon="shield-outline" href="/consent" />
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function QuickLink({
  label,
  icon,
  href,
}: {
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  href: string;
}) {
  const router = useRouter();
  return (
    <Pressable
      onPress={() => router.push(href as never)}
      className="flex-row items-center gap-1.5 rounded-full border border-hairline bg-surface-muted px-3 py-2 active:opacity-80"
    >
      <Ionicons name={icon} size={14} color={colors.accentDeep} />
      <Text className="text-xs font-medium text-text-secondary">{label}</Text>
    </Pressable>
  );
}
