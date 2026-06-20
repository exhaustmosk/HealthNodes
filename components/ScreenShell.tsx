import { ReactNode } from "react";
import { ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

type ScreenShellProps = {
  children: ReactNode;
  scroll?: boolean;
  className?: string;
};

/** Light-themed scrollable screen wrapper. */
export function ScreenShell({
  children,
  scroll = true,
  className = "",
}: ScreenShellProps) {
  const content = (
    <View className={`flex-1 px-5 pb-6 ${className}`}>{children}</View>
  );

  return (
    <SafeAreaView className="flex-1 bg-canvas" edges={["left", "right"]}>
      {scroll ? (
        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ flexGrow: 1, paddingBottom: 16 }}
        >
          {content}
        </ScrollView>
      ) : (
        content
      )}
    </SafeAreaView>
  );
}
