import { Ionicons } from "@expo/vector-icons";
import { Text, View } from "react-native";

type SnapshotTileProps = {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  value: string;
  tint: string;
};

export function SnapshotTile({ icon, label, value, tint }: SnapshotTileProps) {
  return (
    <View className="aspect-square flex-1 items-center justify-center rounded-3xl border border-hairline bg-surface p-3">
      <View className="mb-2 h-10 w-10 items-center justify-center rounded-2xl bg-surface-muted">
        <Ionicons name={icon} size={20} color={tint} />
      </View>
      <Text className="text-lg font-bold text-text-primary">{value}</Text>
      <Text className="mt-0.5 text-center text-xs text-text-muted">{label}</Text>
    </View>
  );
}

export function SnapshotGrid({
  items,
}: {
  items: readonly {
    id: string;
    label: string;
    value: string;
    icon: keyof typeof Ionicons.glyphMap;
    tint: string;
  }[];
}) {
  const rows = [items.slice(0, 2), items.slice(2, 4)];

  return (
    <View className="gap-3">
      {rows.map((row, rowIndex) => (
        <View key={rowIndex} className="flex-row gap-3">
          {row.map((item) => (
            <SnapshotTile
              key={item.id}
              icon={item.icon}
              label={item.label}
              value={item.value}
              tint={item.tint}
            />
          ))}
        </View>
      ))}
    </View>
  );
}
