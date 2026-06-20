import { Ionicons } from "@expo/vector-icons";
import { Text, View } from "react-native";

type QuickStatProps = {
  icon: keyof typeof Ionicons.glyphMap;
  value: string;
  label: string;
};

export function QuickStat({ icon, value, label }: QuickStatProps) {
  return (
    <View className="flex-1 items-center rounded-2xl bg-surface px-2 py-3">
      <Ionicons name={icon} size={18} color="#38BDF8" />
      <Text className="mt-1.5 text-base font-bold text-text-primary">
        {value}
      </Text>
      <Text className="mt-0.5 text-center text-[10px] leading-3 text-text-muted">
        {label}
      </Text>
    </View>
  );
}

export function QuickStatsRow({
  records = "—",
  permissions = "—",
  security = "—",
}: {
  records?: string;
  permissions?: string;
  security?: string;
}) {
  return (
    <View className="flex-row gap-2.5">
      <QuickStat icon="folder-outline" value={records} label="Records" />
      <QuickStat icon="key-outline" value={permissions} label="Active Permissions" />
      <QuickStat icon="shield-checkmark-outline" value={security} label="Security Score" />
    </View>
  );
}
