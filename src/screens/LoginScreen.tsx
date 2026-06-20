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

import { useAuth } from "@/context/AuthContext";
import { colors } from "@/constants/theme";

type LoginScreenProps = {
  onNavigateSignUp: () => void;
};

export default function LoginScreen({ onNavigateSignUp }: LoginScreenProps) {
  const { signIn, isConfigured } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [focusedField, setFocusedField] = useState<"email" | "password" | null>(
    null,
  );

  const authorize = async () => {
    if (!email.trim() || !password) {
      setError("Enter your email and password.");
      return;
    }
    setError(null);
    setIsLoading(true);
    try {
      await signIn(email, password);
      // On success the auth gate routes into the vault automatically.
    } catch (e) {
      setError(e instanceof Error ? e.message : "Sign-in failed.");
    } finally {
      setIsLoading(false);
    }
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

          {!isConfigured ? (
            <View className="mt-6 rounded-2xl border border-amber-300 bg-amber-50 p-4">
              <Text className="text-xs leading-5 text-amber-800">
                Supabase isn&apos;t configured yet. Copy{" "}
                <Text className="font-bold">.env.example</Text> to{" "}
                <Text className="font-bold">.env</Text>, add your project URL and
                anon key, then restart Expo.
              </Text>
            </View>
          ) : null}

          {/* Sign-in card */}
          <View className="mt-10 rounded-3xl border border-gray-200 bg-white p-6 shadow-sm">
            <Text className="text-sm font-semibold uppercase tracking-wider text-text-muted">
              Patient Access
            </Text>

            <Text className="mt-4 text-sm font-medium text-text-secondary">
              Email
            </Text>
            <TextInput
              value={email}
              onChangeText={setEmail}
              placeholder="riya@example.com"
              placeholderTextColor={colors.textMuted}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="email-address"
              onFocus={() => setFocusedField("email")}
              onBlur={() => setFocusedField(null)}
              className={`mt-2 rounded-2xl border bg-white px-4 py-4 text-base text-text-primary ${
                focusedField === "email" ? "border-accent" : "border-gray-200"
              }`}
            />

            <Text className="mt-4 text-sm font-medium text-text-secondary">
              Password
            </Text>
            <TextInput
              value={password}
              onChangeText={setPassword}
              placeholder="••••••••"
              placeholderTextColor={colors.textMuted}
              secureTextEntry
              autoCapitalize="none"
              onFocus={() => setFocusedField("password")}
              onBlur={() => setFocusedField(null)}
              onSubmitEditing={authorize}
              className={`mt-2 rounded-2xl border bg-white px-4 py-4 text-base text-text-primary ${
                focusedField === "password" ? "border-accent" : "border-gray-200"
              }`}
            />

            {error ? (
              <Text className="mt-3 text-sm font-medium text-red-500">{error}</Text>
            ) : null}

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
                    Authorizing & unlocking vault…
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
