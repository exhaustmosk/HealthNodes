/** SovereignRx-inspired light theme tokens for React Navigation APIs. */
export const colors = {
  canvas: "#F4F6F8",
  surface: "#FFFFFF",
  surfaceMuted: "#F8FAFC",
  hairline: "#E2E8F0",
  accent: "#38BDF8",
  accentDeep: "#1E40AF",
  accentLight: "#E0F2FE",
  amber: "#D97706",
  amberLight: "#FEF3C7",
  textPrimary: "#0F172A",
  textSecondary: "#475569",
  textMuted: "#94A3B8",
  tabInactive: "#94A3B8",
  success: "#2563EB",
} as const;

export type AppColor = keyof typeof colors;
