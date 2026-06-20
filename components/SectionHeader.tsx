import { Text, View } from "react-native";

type SectionHeaderProps = {
  title: string;
  subtitle?: string;
  action?: string;
};

export function SectionHeader({ title, subtitle, action }: SectionHeaderProps) {
  return (
    <View className="mb-4 flex-row items-end justify-between">
      <View className="flex-1">
        <Text className="text-lg font-bold text-text-primary">{title}</Text>
        {subtitle ? (
          <Text className="mt-0.5 text-sm text-text-muted">{subtitle}</Text>
        ) : null}
      </View>
      {action ? (
        <Text className="text-sm font-semibold text-accent">{action}</Text>
      ) : null}
    </View>
  );
}
