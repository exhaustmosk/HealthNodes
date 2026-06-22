import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { Image, Pressable, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { assets } from "@/constants/assets";
import { colors } from "@/constants/theme";
import { useNotificationBadge } from "@/hooks/useHealthData";

/** Top bar — logo and notifications (with badge). */
export function AppHeader() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const badge = useNotificationBadge();

  const badgeLabel = badge.data && badge.data > 99 ? "99+" : String(badge.data ?? "");

  return (
    <View
      style={{ paddingTop: insets.top, backgroundColor: colors.canvas }}
      className="px-5 pb-3"
    >
      <View className="flex-row items-center justify-between">
        <Pressable
          onPress={() => router.push("/(tabs)")}
          hitSlop={8}
          className="active:opacity-80"
          accessibilityRole="button"
          accessibilityLabel="Go to home"
        >
          <Image
            source={assets.logo}
            accessibilityLabel="HealthNode logo"
            resizeMode="contain"
            className="h-12 w-12"
          />
        </Pressable>

        <View className="flex-row items-center gap-2">
          <Pressable
            onPress={() => router.push("/notifications")}
            hitSlop={8}
            className="relative h-10 w-10 items-center justify-center rounded-full bg-surface active:opacity-80"
            accessibilityRole="button"
            accessibilityLabel={
              badge.data ? `Notifications, ${badge.data} unread` : "Notifications"
            }
          >
            <Ionicons
              name={badge.data ? "notifications" : "notifications-outline"}
              size={20}
              color={badge.data ? colors.accentDeep : colors.textSecondary}
            />
            {badge.data && badge.data > 0 ? (
              <View className="absolute -right-0.5 -top-0.5 min-h-[18px] min-w-[18px] items-center justify-center rounded-full bg-red-500 px-1">
                <Text className="text-[10px] font-bold text-white">{badgeLabel}</Text>
              </View>
            ) : null}
          </Pressable>
        </View>
      </View>
    </View>
  );
}
