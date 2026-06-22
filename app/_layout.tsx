import "react-native-get-random-values";
import "../global.css";

import { QueryClientProvider } from "@tanstack/react-query";
import { Stack, useRouter, useSegments } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useEffect } from "react";
import { ActivityIndicator, Text, TouchableOpacity, View } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { ErrorState, LoadingState } from "@/components/QueryStates";
import { AuthProvider, useAuth } from "@/context/AuthContext";
import { useEnsureSeeded } from "@/hooks/useHealthData";
import { getQueryErrorMessage } from "@/lib/errors";
import { getSupabaseConfigError } from "@/lib/supabase";
import { queryClient } from "@/lib/queryClient";
import { colors } from "@/constants/theme";

SplashScreen.preventAutoHideAsync().catch(() => {});

function AuthGate() {
  const { session, initializing, isConfigured, signOut } = useAuth();
  const segments = useSegments();
  const router = useRouter();
  const configError = getSupabaseConfigError();

  const seed = useEnsureSeeded();

  useEffect(() => {
    if (initializing) return;

    const root = segments[0] as string | undefined;
    const onAuthScreen = root === undefined || root === "signup";

    // When Supabase isn't configured yet, leave the user on the auth screens
    // (they render a helpful "connect Supabase" message).
    if (!isConfigured) return;

    if (session && onAuthScreen) {
      router.replace("/(tabs)");
    } else if (!session && !onAuthScreen) {
      router.replace("/");
    }
  }, [session, initializing, isConfigured, segments, router]);

  if (initializing) {
    return (
      <View className="flex-1 items-center justify-center bg-canvas">
        <ActivityIndicator size="large" color={colors.accent} />
      </View>
    );
  }

  if (session && configError) {
    return (
      <View className="flex-1 justify-center bg-canvas px-6">
        <ErrorState message={configError} />
        <TouchableOpacity
          onPress={() => void signOut().then(() => router.replace("/"))}
          activeOpacity={0.85}
          className="mt-4 items-center rounded-xl border border-hairline bg-surface py-3"
        >
          <Text className="text-sm font-semibold text-text-secondary">Sign out</Text>
        </TouchableOpacity>
      </View>
    );
  }

  if (session && seed.isLoading) {
    return (
      <View className="flex-1 justify-center bg-canvas">
        <LoadingState label="Preparing your vault…" />
      </View>
    );
  }

  if (session && seed.isError) {
    return (
      <View className="flex-1 justify-center bg-canvas px-6">
        <ErrorState
          message={getQueryErrorMessage(seed.error)}
          onRetry={() => seed.refetch()}
        />
        <TouchableOpacity
          onPress={() => void signOut().then(() => router.replace("/"))}
          activeOpacity={0.85}
          className="mt-4 items-center rounded-xl border border-hairline bg-surface py-3"
        >
          <Text className="text-sm font-semibold text-text-secondary">Sign out</Text>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: colors.canvas },
      }}
    >
      <Stack.Screen name="index" />
      <Stack.Screen name="signup" />
      <Stack.Screen name="upload" />
      <Stack.Screen name="consent" />
      <Stack.Screen name="safety" />
      <Stack.Screen name="fraud" />
      <Stack.Screen name="notifications" />
      <Stack.Screen name="profile" />
      <Stack.Screen name="(tabs)" />
    </Stack>
  );
}

export default function RootLayout() {
  useEffect(() => {
    SplashScreen.hideAsync().catch(() => {});
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <SafeAreaProvider>
          <StatusBar style="dark" />
          <AuthGate />
        </SafeAreaProvider>
      </AuthProvider>
    </QueryClientProvider>
  );
}
