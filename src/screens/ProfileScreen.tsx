import { Ionicons } from "@expo/vector-icons";
import { Image, Text, TouchableOpacity, View } from "react-native";

import { Card } from "@/components/Card";
import { ScreenShell } from "@/components/ScreenShell";
import { SectionHeader } from "@/components/SectionHeader";
import { assets } from "@/constants/assets";
import { colors } from "@/constants/theme";
import { useAuth } from "@/context/AuthContext";
import { useProfile } from "@/hooks/useHealthData";

const SETTINGS = [
  { id: "security", label: "Security & Keys", icon: "lock-closed-outline" },
  { id: "privacy", label: "Privacy Controls", icon: "eye-off-outline" },
  { id: "notifications", label: "Notifications", icon: "notifications-outline" },
  { id: "help", label: "Help & Support", icon: "help-circle-outline" },
] as const;

export default function ProfileScreen() {
  const { data: profile } = useProfile();
  const { signOut } = useAuth();

  return (
    <ScreenShell>
      <View className="items-center pt-4">
        <View className="h-20 w-20 items-center justify-center overflow-hidden rounded-full border-2 border-accent/20 bg-accent-light">
          <Image
            source={assets.logo}
            resizeMode="contain"
            className="h-14 w-14"
          />
        </View>
        <Text className="mt-4 text-xl font-bold text-text-primary">
          {profile?.fullName ?? "Vault Owner"}
        </Text>
        <Text className="mt-1 text-sm text-text-muted">
          {profile?.healthHandle
            ? `@${profile.healthHandle} · E2EE Active`
            : "Vault Owner · E2EE Active"}
        </Text>
      </View>

      <View className="mt-8">
        <Card variant="muted">
          <View className="flex-row items-center justify-between">
            <View>
              <Text className="text-sm font-semibold text-text-primary">
                Security Score
              </Text>
              <Text className="mt-0.5 text-xs text-text-muted">
                Your vault is fully protected
              </Text>
            </View>
            <Text className="text-2xl font-bold text-accent">
              {profile ? `${profile.securityScore}%` : "—"}
            </Text>
          </View>
        </Card>
      </View>

      <View className="mt-8">
        <SectionHeader title="Settings" />
        <View className="gap-2">
          {SETTINGS.map((item) => (
            <TouchableOpacity
              key={item.id}
              activeOpacity={0.7}
              className="flex-row items-center rounded-2xl border border-hairline bg-surface px-4 py-4"
            >
              <View className="mr-4 h-10 w-10 items-center justify-center rounded-xl bg-surface-muted">
                <Ionicons
                  name={item.icon}
                  size={18}
                  color={colors.textSecondary}
                />
              </View>
              <Text className="flex-1 text-base font-medium text-text-primary">
                {item.label}
              </Text>
              <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
            </TouchableOpacity>
          ))}
        </View>
      </View>

      <TouchableOpacity
        activeOpacity={0.8}
        onPress={signOut}
        className="mt-8 flex-row items-center justify-center gap-2 rounded-2xl border border-red-200 bg-red-50 py-4"
      >
        <Ionicons name="log-out-outline" size={18} color="#EF4444" />
        <Text className="text-sm font-bold text-red-500">Sign Out</Text>
      </TouchableOpacity>
    </ScreenShell>
  );
}
