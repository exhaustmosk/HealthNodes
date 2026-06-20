import { Ionicons } from "@expo/vector-icons";
import { Text, View } from "react-native";

import { colors } from "@/constants/theme";

/** Hero vault status card with teal glow and shield ring. */
export function VaultHeroCard() {
  return (
    <View
      className="overflow-hidden rounded-3xl border border-accent/15 bg-surface p-5"
      style={{
        shadowColor: colors.accent,
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.12,
        shadowRadius: 16,
        elevation: 4,
      }}
    >
      <View className="absolute -right-6 -top-6 h-32 w-32 rounded-full bg-accent-light/60" />

      <View className="flex-row items-center justify-between">
        <View className="flex-1">
          <Text className="text-[11px] font-semibold uppercase tracking-[0.15em] text-text-muted">
            Vault Status
          </Text>
          <Text className="mt-1 text-3xl font-bold text-accent-deep">
            Protected
          </Text>
          <Text className="mt-2 text-sm text-text-secondary">
            End-to-end encrypted · Patient owned
          </Text>
        </View>

        <View className="h-[72px] w-[72px] items-center justify-center rounded-full border-[5px] border-accent/20 bg-accent-light">
          <View className="h-12 w-12 items-center justify-center rounded-full bg-surface">
            <Ionicons
              name="shield-checkmark"
              size={26}
              color={colors.accentDeep}
            />
          </View>
        </View>
      </View>
    </View>
  );
}
