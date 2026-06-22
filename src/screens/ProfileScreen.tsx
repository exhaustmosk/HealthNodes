import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Image,
  Linking,
  Modal,
  ScrollView,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";

import { Card } from "@/components/Card";
import { ScreenShell } from "@/components/ScreenShell";
import { SectionHeader } from "@/components/SectionHeader";
import { assets } from "@/constants/assets";
import { colors } from "@/constants/theme";
import { useAuth } from "@/context/AuthContext";
import {
  useActiveConsents,
  useAddSecurityLog,
  useAppointments,
  useDoctors,
  useProfile,
  useRotateSigningKeys,
  useSecurityLogs,
  useUpdatePreferences,
  useUpdateProfile,
  useVaultCategories,
} from "@/hooks/useHealthData";
import { getQueryErrorMessage } from "@/lib/errors";
import { DEFAULT_PREFERENCES, type Preferences } from "@/lib/models";

type SettingId = "security" | "privacy" | "notifications" | "help";

const SETTINGS: { id: SettingId; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { id: "security", label: "Security & Keys", icon: "lock-closed-outline" },
  { id: "privacy", label: "Privacy Controls", icon: "eye-off-outline" },
  { id: "notifications", label: "Notifications", icon: "notifications-outline" },
  { id: "help", label: "Help & Support", icon: "help-circle-outline" },
];

const SETTING_TITLE: Record<SettingId, string> = {
  security: "Security & Keys",
  privacy: "Privacy Controls",
  notifications: "Notifications",
  help: "Help & Support",
};

type StatProps = { icon: keyof typeof Ionicons.glyphMap; label: string; value: string };

function Stat({ icon, label, value }: StatProps) {
  return (
    <View className="flex-1 items-center rounded-2xl border border-hairline bg-surface px-2 py-3.5">
      <Ionicons name={icon} size={18} color={colors.accentDeep} />
      <Text className="mt-1.5 text-lg font-bold text-text-primary">{value}</Text>
      <Text className="text-[11px] text-text-muted">{label}</Text>
    </View>
  );
}

function ToggleRow({
  label,
  description,
  value,
  onValueChange,
}: {
  label: string;
  description: string;
  value: boolean;
  onValueChange: (v: boolean) => void;
}) {
  return (
    <View className="flex-row items-center justify-between gap-3 border-b border-hairline py-4">
      <View className="flex-1">
        <Text className="text-base font-medium text-text-primary">{label}</Text>
        <Text className="mt-0.5 text-xs text-text-muted">{description}</Text>
      </View>
      <Switch
        value={value}
        onValueChange={onValueChange}
        trackColor={{ false: "#CBD5E1", true: colors.accent }}
        thumbColor="#FFFFFF"
      />
    </View>
  );
}

export default function ProfileScreen({ onBack }: { onBack?: () => void } = {}) {
  const router = useRouter();
  const { user, signOut } = useAuth();
  const { data: profile } = useProfile();
  const updateProfile = useUpdateProfile();
  const updatePreferences = useUpdatePreferences();
  const addSecurityLog = useAddSecurityLog();
  const rotateSigningKeys = useRotateSigningKeys();

  const categories = useVaultCategories();
  const doctors = useDoctors();
  const appointments = useAppointments();
  const consents = useActiveConsents();
  const securityLogs = useSecurityLogs();

  const [editing, setEditing] = useState(false);
  const [fullName, setFullName] = useState("");
  const [handle, setHandle] = useState("");
  const [error, setError] = useState<string | null>(null);

  const [activeModal, setActiveModal] = useState<SettingId | null>(null);
  const [optimistic, setOptimistic] = useState<Preferences | null>(null);
  const [prefError, setPrefError] = useState<string | null>(null);
  const [keyNotice, setKeyNotice] = useState<string | null>(null);
  const [signingOut, setSigningOut] = useState(false);

  const serverPrefs = profile?.preferences ?? DEFAULT_PREFERENCES;
  const prefs = optimistic ?? serverPrefs;

  const recordCount = useMemo(
    () => (categories.data ?? []).reduce((sum, c) => sum + c.records.length, 0),
    [categories.data],
  );

  const startEdit = () => {
    setFullName(profile?.fullName ?? "");
    setHandle(profile?.healthHandle ?? "");
    setError(null);
    setEditing(true);
  };

  const save = () => {
    if (!fullName.trim()) {
      setError("Name can't be empty.");
      return;
    }
    setError(null);
    updateProfile.mutate(
      { fullName, healthHandle: handle },
      {
        onSuccess: () => setEditing(false),
        onError: (e) => setError(getQueryErrorMessage(e)),
      },
    );
  };

  const toggle = (key: keyof Preferences) => {
    const next = { ...prefs, [key]: !prefs[key] };
    setPrefError(null);
    setOptimistic(next);
    updatePreferences.mutate(next, {
      onError: (e) => {
        setOptimistic(null);
        setPrefError(getQueryErrorMessage(e));
      },
      onSuccess: () => setOptimistic(null),
    });
  };

  const rotateKeys = () => {
    setKeyNotice(null);
    rotateSigningKeys.mutate(undefined, {
      onSuccess: (info) => {
        addSecurityLog.mutate({
          message: `Ed25519 signing key rotated. New fingerprint ${info.fingerprint}.`,
          icon: "key-outline",
        });
        setKeyNotice(`New signing key published · ${info.fingerprint.slice(0, 12)}…`);
      },
      onError: (e) => setKeyNotice(getQueryErrorMessage(e)),
    });
  };

  const closeModal = () => {
    setActiveModal(null);
    setPrefError(null);
    setKeyNotice(null);
  };

  const performSignOut = async () => {
    setSigningOut(true);
    try {
      await signOut();
      router.replace("/");
    } catch (e) {
      Alert.alert(
        "Sign out failed",
        e instanceof Error ? e.message : "Could not sign out. Try again.",
      );
    } finally {
      setSigningOut(false);
    }
  };

  const confirmSignOut = () => {
    Alert.alert(
      "Sign out?",
      "You'll return to the login screen. Your vault data stays encrypted on the server.",
      [
        { text: "Cancel", style: "cancel" },
        { text: "Sign out", style: "destructive", onPress: () => void performSignOut() },
      ],
    );
  };

  return (
    <ScreenShell>
      {onBack ? (
        <TouchableOpacity
          activeOpacity={0.7}
          onPress={onBack}
          className="mb-2 h-10 w-10 items-center justify-center rounded-full border border-gray-200 bg-white"
        >
          <Ionicons name="arrow-back" size={20} color={colors.textPrimary} />
        </TouchableOpacity>
      ) : null}
      {/* Identity */}
      <View className="items-center pt-4">
        <View className="h-20 w-20 items-center justify-center overflow-hidden rounded-full border-2 border-accent/20 bg-accent-light">
          <Image source={assets.logo} resizeMode="contain" className="h-14 w-14" />
        </View>

        {editing ? (
          <View className="mt-5 w-full">
            <Text className="text-xs font-semibold uppercase tracking-wider text-text-muted">
              Full name
            </Text>
            <TextInput
              value={fullName}
              onChangeText={setFullName}
              placeholder="Your name"
              placeholderTextColor={colors.textMuted}
              className="mt-2 rounded-2xl border border-gray-200 bg-white px-4 py-3.5 text-base text-text-primary"
            />
            <Text className="mt-4 text-xs font-semibold uppercase tracking-wider text-text-muted">
              Health handle
            </Text>
            <TextInput
              value={handle}
              onChangeText={setHandle}
              autoCapitalize="none"
              placeholder="e.g. riya.health"
              placeholderTextColor={colors.textMuted}
              className="mt-2 rounded-2xl border border-gray-200 bg-white px-4 py-3.5 text-base text-text-primary"
            />

            {error ? (
              <Text className="mt-3 text-sm font-medium text-red-500">{error}</Text>
            ) : null}

            <View className="mt-4 flex-row gap-2">
              <TouchableOpacity
                activeOpacity={0.8}
                onPress={() => setEditing(false)}
                className="flex-1 items-center rounded-2xl border border-hairline bg-surface py-3.5"
              >
                <Text className="text-sm font-semibold text-text-secondary">Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                activeOpacity={0.85}
                onPress={save}
                disabled={updateProfile.isPending}
                className="flex-1 flex-row items-center justify-center gap-2 rounded-2xl bg-accent py-3.5"
              >
                {updateProfile.isPending ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Ionicons name="checkmark" size={16} color="#FFFFFF" />
                )}
                <Text className="text-sm font-bold text-white">Save</Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : (
          <>
            <Text className="mt-4 text-xl font-bold text-text-primary">
              {profile?.fullName ?? "Vault Owner"}
            </Text>
            <Text className="mt-1 text-sm text-text-muted">
              {profile?.healthHandle
                ? `@${profile.healthHandle} · E2EE Active`
                : "E2EE Active"}
            </Text>
            {user?.email ? (
              <Text className="mt-0.5 text-xs text-text-muted">{user.email}</Text>
            ) : null}

            <TouchableOpacity
              activeOpacity={0.8}
              onPress={startEdit}
              className="mt-4 flex-row items-center gap-1.5 rounded-full border border-hairline bg-surface px-4 py-2"
            >
              <Ionicons name="create-outline" size={15} color={colors.accentDeep} />
              <Text className="text-xs font-semibold text-accent-deep">Edit profile</Text>
            </TouchableOpacity>
          </>
        )}
      </View>

      {/* Live stats */}
      <View className="mt-8 flex-row gap-2">
        <Stat icon="documents-outline" label="Records" value={String(recordCount)} />
        <Stat icon="people-outline" label="Care team" value={String(doctors.data?.length ?? 0)} />
        <Stat icon="calendar-outline" label="Visits" value={String(appointments.data?.length ?? 0)} />
        <Stat icon="key-outline" label="Consents" value={String(consents.data?.length ?? 0)} />
      </View>

      {/* Security score */}
      <View className="mt-4">
        <Card variant="muted">
          <View className="flex-row items-center justify-between">
            <View className="flex-1 pr-3">
              <Text className="text-sm font-semibold text-text-primary">
                Security Score
              </Text>
              <Text className="mt-0.5 text-xs text-text-muted">
                On-device keys · end-to-end encrypted vault
              </Text>
            </View>
            <Text className="text-2xl font-bold text-accent">
              {profile ? `${profile.securityScore}%` : "—"}
            </Text>
          </View>
        </Card>
      </View>

      {/* Settings */}
      <View className="mt-8">
        <SectionHeader title="Settings" />
        <View className="gap-2">
          {SETTINGS.map((item) => (
            <TouchableOpacity
              key={item.id}
              activeOpacity={0.7}
              onPress={() => setActiveModal(item.id)}
              className="flex-row items-center rounded-2xl border border-hairline bg-surface px-4 py-4"
            >
              <View className="mr-4 h-10 w-10 items-center justify-center rounded-xl bg-surface-muted">
                <Ionicons name={item.icon} size={18} color={colors.textSecondary} />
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
        onPress={confirmSignOut}
        disabled={signingOut}
        className="mb-24 mt-8 flex-row items-center justify-center gap-2 rounded-2xl border border-red-200 bg-red-50 py-4"
      >
        {signingOut ? (
          <ActivityIndicator size="small" color="#EF4444" />
        ) : (
          <Ionicons name="log-out-outline" size={18} color="#EF4444" />
        )}
        <Text className="text-sm font-bold text-red-500">
          {signingOut ? "Signing out…" : "Sign Out"}
        </Text>
      </TouchableOpacity>

      {/* Settings modal */}
      <Modal
        visible={activeModal !== null}
        animationType="slide"
        transparent
        onRequestClose={closeModal}
      >
        <View className="flex-1 justify-end bg-black/40">
          <View className="max-h-[80%] rounded-t-3xl bg-canvas px-5 pb-8 pt-4">
            <View className="mb-2 flex-row items-center justify-between">
              <Text className="text-lg font-bold text-text-primary">
                {activeModal ? SETTING_TITLE[activeModal] : ""}
              </Text>
              <TouchableOpacity
                activeOpacity={0.7}
                onPress={closeModal}
                className="h-9 w-9 items-center justify-center rounded-full bg-surface-muted"
              >
                <Ionicons name="close" size={18} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <ScrollView showsVerticalScrollIndicator={false}>
              {prefError ? (
                <View className="mb-3 rounded-2xl border border-red-200 bg-red-50 p-3">
                  <Text className="text-sm font-medium text-red-600">{prefError}</Text>
                </View>
              ) : null}

              {activeModal === "privacy" ? (
                <View>
                  <ToggleRow
                    label="Approve every access request"
                    description="Nothing is shared until you explicitly grant it."
                    value={prefs.requireApproval}
                    onValueChange={() => toggle("requireApproval")}
                  />
                  <ToggleRow
                    label="AI anomaly monitoring"
                    description="Daemon watches for unusual access patterns."
                    value={prefs.aiAnomalyMonitoring}
                    onValueChange={() => toggle("aiAnomalyMonitoring")}
                  />
                  <ToggleRow
                    label="Allow cross-silo links"
                    description="Show semantic links between data when sharing."
                    value={prefs.shareCrossLinks}
                    onValueChange={() => toggle("shareCrossLinks")}
                  />
                </View>
              ) : null}

              {activeModal === "notifications" ? (
                <View>
                  <ToggleRow
                    label="Access request alerts"
                    description="Notify me when an entity requests my data."
                    value={prefs.notifyAccessRequests}
                    onValueChange={() => toggle("notifyAccessRequests")}
                  />
                  <ToggleRow
                    label="Appointment reminders"
                    description="Remind me before upcoming consultations."
                    value={prefs.notifyAppointments}
                    onValueChange={() => toggle("notifyAppointments")}
                  />
                  <ToggleRow
                    label="Security alerts"
                    description="Notify me about key and vault security events."
                    value={prefs.notifySecurityAlerts}
                    onValueChange={() => toggle("notifySecurityAlerts")}
                  />
                </View>
              ) : null}

              {activeModal === "security" ? (
                <View>
                  <Card variant="muted" className="mb-4">
                    <View className="flex-row items-center justify-between">
                      <Text className="text-sm font-semibold text-text-primary">
                        Vault security score
                      </Text>
                      <Text className="text-xl font-bold text-accent">
                        {profile ? `${profile.securityScore}%` : "—"}
                      </Text>
                    </View>
                    {profile?.keyFingerprint ? (
                      <Text className="mt-2 font-mono text-xs text-text-muted">
                        Ed25519 fingerprint {profile.keyFingerprint}
                      </Text>
                    ) : (
                      <Text className="mt-2 text-xs text-amber-700">
                        No signing key published — generate one to approve access requests.
                      </Text>
                    )}
                  </Card>

                  <TouchableOpacity
                    activeOpacity={0.85}
                    onPress={rotateKeys}
                    disabled={rotateSigningKeys.isPending}
                    className="mb-2 flex-row items-center justify-center gap-2 rounded-2xl bg-accent py-3.5"
                  >
                    {rotateSigningKeys.isPending ? (
                      <ActivityIndicator size="small" color="#FFFFFF" />
                    ) : (
                      <Ionicons name="refresh" size={16} color="#FFFFFF" />
                    )}
                    <Text className="text-sm font-bold text-white">
                      Rotate signing keys
                    </Text>
                  </TouchableOpacity>
                  {keyNotice ? (
                    <Text className="mb-2 text-center text-xs font-medium text-accent-deep">
                      {keyNotice}
                    </Text>
                  ) : null}

                  <Text className="mb-2 mt-3 text-xs font-semibold uppercase tracking-wider text-text-muted">
                    Recent security activity
                  </Text>
                  {securityLogs.isLoading ? (
                    <ActivityIndicator color={colors.accent} />
                  ) : (securityLogs.data ?? []).length === 0 ? (
                    <Text className="text-sm text-text-muted">No security events yet.</Text>
                  ) : (
                    (securityLogs.data ?? []).slice(0, 8).map((log) => (
                      <View key={log.id} className="flex-row items-start gap-3 py-2.5">
                        <Ionicons name={log.icon} size={16} color={colors.accentDeep} />
                        <View className="flex-1">
                          <Text className="text-sm text-text-primary">{log.message}</Text>
                          <Text className="mt-0.5 text-xs text-text-muted">{log.time}</Text>
                        </View>
                      </View>
                    ))
                  )}
                </View>
              ) : null}

              {activeModal === "help" ? (
                <View>
                  <Text className="text-sm leading-6 text-text-secondary">
                    HealthNode is your sovereign health vault. Your records are
                    encrypted on-device; you control every share with explicit consent.
                  </Text>

                  <TouchableOpacity
                    activeOpacity={0.8}
                    onPress={() =>
                      Linking.openURL(
                        "mailto:support@healthnode.app?subject=HealthNode%20Support",
                      )
                    }
                    className="mt-4 flex-row items-center gap-3 rounded-2xl border border-hairline bg-surface px-4 py-4"
                  >
                    <Ionicons name="mail-outline" size={18} color={colors.accentDeep} />
                    <Text className="flex-1 text-base font-medium text-text-primary">
                      Email support
                    </Text>
                    <Ionicons name="open-outline" size={16} color={colors.textMuted} />
                  </TouchableOpacity>

                  <TouchableOpacity
                    activeOpacity={0.8}
                    onPress={() =>
                      Linking.openURL("https://supabase.com/dashboard")
                    }
                    className="mt-2 flex-row items-center gap-3 rounded-2xl border border-hairline bg-surface px-4 py-4"
                  >
                    <Ionicons name="documents-outline" size={18} color={colors.accentDeep} />
                    <Text className="flex-1 text-base font-medium text-text-primary">
                      Backend dashboard
                    </Text>
                    <Ionicons name="open-outline" size={16} color={colors.textMuted} />
                  </TouchableOpacity>

                  <Text className="mt-5 text-center text-xs text-text-muted">
                    HealthNode · v1.0.0
                  </Text>
                </View>
              ) : null}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </ScreenShell>
  );
}
