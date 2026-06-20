import { ReactNode } from "react";
import { View } from "react-native";

type CardProps = {
  children: ReactNode;
  className?: string;
  variant?: "default" | "hero" | "muted";
};

const variants = {
  default: "border-hairline bg-surface",
  hero: "border-accent/20 bg-surface",
  muted: "border-hairline bg-surface-muted",
} as const;

export function Card({
  children,
  className = "",
  variant = "default",
}: CardProps) {
  return (
    <View
      className={`rounded-3xl border p-5 shadow-sm ${variants[variant]} ${className}`}
      style={{
        shadowColor: "#0F172A",
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.06,
        shadowRadius: 8,
        elevation: 2,
      }}
    >
      {children}
    </View>
  );
}
