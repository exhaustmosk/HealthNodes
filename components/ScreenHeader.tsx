import { Text, View } from "react-native";

type ScreenHeaderProps = {
  title: string;
  subtitle?: string;
};

export function ScreenHeader({ title, subtitle }: ScreenHeaderProps) {
  return (
    <View className="mb-5 mt-2">
      <Text className="text-2xl font-bold tracking-tight text-text-primary">
        {title}
      </Text>
      {subtitle ? (
        <Text className="mt-1 text-sm text-text-muted">{subtitle}</Text>
      ) : null}
    </View>
  );
}
