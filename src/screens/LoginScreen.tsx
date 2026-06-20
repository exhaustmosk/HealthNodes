import { Ionicons } from "@expo/vector-icons";
import { useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { colors } from "@/constants/theme";

type LoginScreenProps = {
  onLoginSuccess: () => void;
  onNavigateSignUp: () => void;
};

export default function LoginScreen({
  onLoginSuccess,
  onNavigateSignUp,
}: LoginScreenProps) {
  const [handle, setHandle] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [focused, setFocused] = useState(false);

  const authorize = () => {
    setIsLoading(true);
    setTimeout(() => {
      setIsLoading(false);
      onLoginSuccess();
    }, 1000);
  };

  return (
    <SafeAreaView className="flex-1 bg-white" edges={["top", "left", "right"]}>
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        className="flex-1"
      >
        <ScrollView
          contentContainerClassName="flex-grow justify-center px-6 py-10"
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* Shield icon */}
          <View className="mb-8 items-center">
            <View className="h-20 w-20 items-center justify-center rounded-3xl bg-accent-light">
              <Ionicons name="shield-half-outline" size={40} color={colors.accent} />
            </View>
          </View>

          {/* Branding */}
          <Text className="text-center text-3xl font-bold tracking-[0.2em] text-text-primary">
            HEALTHNODE
          </Text>
          <Text className="mt-2 text-center text-base text-text-muted">
            Sovereign Health Vault
          </Text>

          {/* Sign-in card */}
          <View className="mt-10 rounded-3xl border border-gray-200 bg-white p-6 shadow-sm">
            <Text className="text-sm font-semibold uppercase tracking-wider text-text-muted">
              Patient Access
            </Text>

            <Text className="mt-4 text-sm font-medium text-text-secondary">
              Patient ID / Handle
            </Text>
            <TextInput
              value={handle}
              onChangeText={setHandle}
              placeholder="e.g., riya.healthnode"
              placeholderTextColor={colors.textMuted}
              autoCapitalize="none"
              autoCorrect={false}
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
              className={`mt-2 rounded-2xl border bg-white px-4 py-4 text-base text-text-primary ${
                focused ? "border-accent" : "border-gray-200"
              }`}
            />

            <TouchableOpacity
              activeOpacity={0.85}
              onPress={authorize}
              disabled={isLoading}
              className="mt-6 items-center rounded-2xl bg-accent py-4"
            >
              {isLoading ? (
                <View className="flex-row items-center gap-2">
                  <ActivityIndicator size="small" color="#FFFFFF" />
                  <Text className="text-sm font-semibold text-white">
                    Signing challenge string client-side…
                  </Text>
                </View>
              ) : (
                <Text className="text-base font-bold text-white">
                  Authorize & Open Vault
                </Text>
              )}
            </TouchableOpacity>
          </View>

          <TouchableOpacity
            activeOpacity={0.7}
            onPress={onNavigateSignUp}
            className="mt-8 items-center py-2"
          >
            <Text className="text-sm font-medium text-accent">
              Don&apos;t have a vault?{" "}
              <Text className="font-bold text-accent-deep">Create account</Text>
            </Text>
          </TouchableOpacity>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
