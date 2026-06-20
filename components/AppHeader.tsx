import { Ionicons } from "@expo/vector-icons";
import { Image, TouchableOpacity, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { assets } from "@/constants/assets";
import { colors } from "@/constants/theme";

/** Top bar — logo, notifications, profile avatar. */
export function AppHeader() {
  const insets = useSafeAreaInsets();

  return (
    <View
      style={{ paddingTop: insets.top, backgroundColor: colors.canvas }}
      className="px-5 pb-3"
    >
      <View className="flex-row items-center justify-between">
        <Image
          source={assets.logo}
          accessibilityLabel="HealthNode logo"
          resizeMode="contain"
          className="h-12 w-12"
        />

        <View className="flex-row items-center gap-3">
          <TouchableOpacity
            activeOpacity={0.7}
            className="h-10 w-10 items-center justify-center rounded-full bg-surface"
          >
            <Ionicons
              name="notifications-outline"
              size={20}
              color={colors.textSecondary}
            />
          </TouchableOpacity>

          <View className="h-10 w-10 items-center justify-center overflow-hidden rounded-full border border-hairline bg-accent-light">
            <Ionicons name="person" size={18} color={colors.accentDeep} />
          </View>
        </View>
      </View>
    </View>
  );
}
