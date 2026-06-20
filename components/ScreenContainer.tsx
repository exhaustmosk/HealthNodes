import { ReactNode } from "react";
import { ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

type ScreenContainerProps = {
  children: ReactNode;
  scroll?: boolean;
  className?: string;
};

export function ScreenContainer({
  children,
  scroll = true,
  className = "",
}: ScreenContainerProps) {
  const content = (
    <View className={`flex-1 px-5 pt-1 ${className}`}>{children}</View>
  );

  return (
    <SafeAreaView className="flex-1 bg-canvas" edges={["left", "right"]}>
      {scroll ? (
        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ flexGrow: 1, paddingBottom: 28 }}
        >
          {content}
        </ScrollView>
      ) : (
        content
      )}
    </SafeAreaView>
  );
}
