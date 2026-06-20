import { Ionicons } from "@expo/vector-icons";
import { Text, TouchableOpacity, View } from "react-native";

import { colors } from "@/constants/theme";

type AccessRequestListItemProps = {
  entity: string;
  time: string;
  department: string;
  nodes: readonly string[];
  onPress?: () => void;
};

export function AccessRequestListItem({
  entity,
  time,
  department,
  nodes,
  onPress,
}: AccessRequestListItemProps) {
  return (
    <TouchableOpacity
      activeOpacity={0.75}
      onPress={onPress}
      className="rounded-3xl border border-hairline bg-surface p-4"
      style={{
        shadowColor: "#0F172A",
        shadowOffset: { width: 0, height: 1 },
        shadowOpacity: 0.04,
        shadowRadius: 6,
        elevation: 1,
      }}
    >
      <View className="flex-row items-start justify-between">
        <Text className="flex-1 text-base font-bold text-text-primary">
          {entity}
        </Text>
        <Text className="text-xs text-text-muted">{time}</Text>
      </View>
      <Text className="mt-1 text-sm text-text-secondary">{department}</Text>
      <Text className="mt-2 text-sm text-text-muted">{nodes.join(" · ")}</Text>
      <View className="mt-3 flex-row items-center gap-1">
        <Text className="text-xs font-semibold text-accent">View request</Text>
        <Ionicons name="chevron-forward" size={14} color={colors.accent} />
      </View>
    </TouchableOpacity>
  );
}
