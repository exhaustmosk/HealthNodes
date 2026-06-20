import { Ionicons } from "@expo/vector-icons";
import { Text, TouchableOpacity, View } from "react-native";

import { colors } from "@/constants/theme";

type CategoryRowProps = {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  count: number;
  onPress?: () => void;
};

export function CategoryRow({
  icon,
  label,
  count,
  onPress,
}: CategoryRowProps) {
  return (
    <TouchableOpacity
      activeOpacity={0.7}
      onPress={onPress}
      className="flex-row items-center rounded-2xl border border-hairline bg-surface px-4 py-4"
    >
      <View className="mr-4 h-11 w-11 items-center justify-center rounded-xl bg-accent-light">
        <Ionicons name={icon} size={20} color={colors.accentDeep} />
      </View>

      <View className="flex-1">
        <Text className="text-base font-semibold text-text-primary">{label}</Text>
        <Text className="mt-0.5 text-sm text-text-muted">{count} records</Text>
      </View>

      <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
    </TouchableOpacity>
  );
}
