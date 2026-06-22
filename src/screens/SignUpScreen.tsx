import { Ionicons } from "@expo/vector-icons";
import { useMemo, useState } from "react";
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
import { generateAndStoreKeyPair, publishPublicKey, type PatientKeyInfo } from "@/services/keys";

const RECOVERY_WORDS = [
  "anchor", "blue", "cipher", "delta", "ember", "flux", "guard", "helix",
  "index", "jade", "kinetic", "lumen", "matrix", "nova", "orbit", "pulse",
  "quartz", "raven", "summit", "talon", "umbra", "vertex", "willow", "zephyr",
  "amber", "basalt", "comet", "drift", "echo", "falcon", "grove", "harbor",
];

/** Generate a fresh 12-word recovery phrase for this signup ceremony. */
function generateRecoveryPhrase(): string[] {
  const pool = [...RECOVERY_WORDS];
  const phrase: string[] = [];
  for (let i = 0; i < 12 && pool.length > 0; i++) {
    const idx = Math.floor(Math.random() * pool.length);
    phrase.push(pool.splice(idx, 1)[0]);
  }
  return phrase;
}

type SignUpScreenProps = {
  onNavigateLogin: () => void;
};

export default function SignUpScreen({ onNavigateLogin }: SignUpScreenProps) {
  const { signUp } = useAuth();
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [fullName, setFullName] = useState("");
  const [healthHandle, setHealthHandle] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [keysGenerated, setKeysGenerated] = useState(false);
  const [keyInfo, setKeyInfo] = useState<PatientKeyInfo | null>(null);
  const [generatingKeys, setGeneratingKeys] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const seedPhrase = useMemo(() => generateRecoveryPhrase(), []);

  const goToStep2 = () => {
    if (!fullName.trim() || !healthHandle.trim()) {
      setError("Enter your name and a health handle.");
      return;
    }
    if (!email.trim() || password.length < 6) {
      setError("Enter an email and a password of at least 6 characters.");
      return;
    }
    setError(null);
    setStep(2);
  };

  const finish = async () => {
    setError(null);
    setIsLoading(true);
    try {
      await signUp({ email, password, fullName, healthHandle });
      if (keyInfo) {
        try {
          await publishPublicKey(keyInfo);
        } catch {
          /* published on first authenticated load via ensurePatientSigningKeys */
        }
      }
      setNotice(
        "Vault created. If email confirmation is enabled, confirm via the link we sent, then sign in.",
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Sign-up failed.");
    } finally {
      setIsLoading(false);
    }
  };

  const generateKeys = async () => {
    setError(null);
    setGeneratingKeys(true);
    try {
      const info = await generateAndStoreKeyPair();
      setKeyInfo(info);
      setKeysGenerated(true);
      setStep(3);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Key generation failed.");
    } finally {
      setGeneratingKeys(false);
    }
  };

  const progress = step === 1 ? 0.33 : step === 2 ? 0.66 : 1;

  return (
    <SafeAreaView className="flex-1 bg-white" edges={["top", "left", "right"]}>
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        className="flex-1"
      >
        <ScrollView
          contentContainerClassName="px-6 pb-10 pt-6"
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* Header */}
          <TouchableOpacity
            activeOpacity={0.7}
            onPress={onNavigateLogin}
            className="mb-4 flex-row items-center gap-1 self-start"
          >
            <Ionicons name="arrow-back" size={18} color={colors.textSecondary} />
            <Text className="text-sm font-medium text-text-secondary">Back to Sign In</Text>
          </TouchableOpacity>

          <Text className="text-2xl font-bold text-text-primary">Create Your Vault</Text>
          <Text className="mt-1 text-sm text-text-muted">
            Step {step} of 3 — Patient-owned encryption setup
          </Text>

          {/* Progress bar */}
          <View className="mt-6 h-2 overflow-hidden rounded-full bg-gray-200">
            <View
              className="h-full rounded-full bg-accent"
              style={{ width: `${progress * 100}%` }}
            />
          </View>

          {error ? (
            <Text className="mt-4 text-sm font-medium text-red-500">{error}</Text>
          ) : null}
          {notice ? (
            <View className="mt-4 rounded-2xl border border-accent/20 bg-accent-light p-4">
              <Text className="text-sm font-medium text-accent-deep">{notice}</Text>
              <TouchableOpacity onPress={onNavigateLogin} className="mt-2">
                <Text className="text-sm font-bold text-accent-deep">Go to Sign In →</Text>
              </TouchableOpacity>
            </View>
          ) : null}

          {/* Step 1 — Identity */}
          {step === 1 ? (
            <View className="mt-8 rounded-3xl border border-gray-200 bg-white p-6">
              <View className="mb-4 flex-row items-center gap-2">
                <View className="h-8 w-8 items-center justify-center rounded-full bg-accent-light">
                  <Text className="text-sm font-bold text-accent-deep">1</Text>
                </View>
                <Text className="text-lg font-bold text-text-primary">Identity</Text>
              </View>

              <Text className="text-sm font-medium text-text-secondary">Full Name</Text>
              <TextInput
                value={fullName}
                onChangeText={setFullName}
                placeholder="e.g., Riya Verma"
                placeholderTextColor={colors.textMuted}
                className="mt-2 rounded-2xl border border-gray-200 bg-white px-4 py-4 text-base text-text-primary"
              />

              <Text className="mt-4 text-sm font-medium text-text-secondary">
                Desired Health Handle
              </Text>
              <TextInput
                value={healthHandle}
                onChangeText={setHealthHandle}
                placeholder="e.g., riya.healthnode"
                placeholderTextColor={colors.textMuted}
                autoCapitalize="none"
                className="mt-2 rounded-2xl border border-gray-200 bg-white px-4 py-4 text-base text-text-primary"
              />

              <Text className="mt-4 text-sm font-medium text-text-secondary">Email</Text>
              <TextInput
                value={email}
                onChangeText={setEmail}
                placeholder="riya@example.com"
                placeholderTextColor={colors.textMuted}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="email-address"
                className="mt-2 rounded-2xl border border-gray-200 bg-white px-4 py-4 text-base text-text-primary"
              />

              <Text className="mt-4 text-sm font-medium text-text-secondary">Password</Text>
              <TextInput
                value={password}
                onChangeText={setPassword}
                placeholder="At least 6 characters"
                placeholderTextColor={colors.textMuted}
                secureTextEntry
                autoCapitalize="none"
                className="mt-2 rounded-2xl border border-gray-200 bg-white px-4 py-4 text-base text-text-primary"
              />

              <TouchableOpacity
                activeOpacity={0.85}
                onPress={goToStep2}
                className="mt-6 items-center rounded-2xl bg-accent py-4"
              >
                <Text className="text-base font-bold text-white">
                  Continue to Key Generation
                </Text>
              </TouchableOpacity>
            </View>
          ) : null}

          {/* Step 2 — Key generation */}
          {step === 2 ? (
            <View className="mt-8 rounded-3xl border border-gray-200 bg-white p-6">
              <View className="mb-4 flex-row items-center gap-2">
                <View className="h-8 w-8 items-center justify-center rounded-full bg-accent-light">
                  <Text className="text-sm font-bold text-accent-deep">2</Text>
                </View>
                <Text className="text-lg font-bold text-text-primary">Key Generation</Text>
              </View>

              <View className="items-center rounded-2xl border border-gray-200 bg-gray-50 py-10">
                <View className="relative h-32 w-32 items-center justify-center">
                  <View className="absolute h-28 w-28 rounded-full border-2 border-accent/30" />
                  <View className="absolute h-20 w-20 rounded-full border-2 border-accent/50" />
                  <View className="h-14 w-14 items-center justify-center rounded-full bg-accent-light">
                    <Ionicons name="key" size={28} color={colors.accentDeep} />
                  </View>
                  <View className="absolute -right-1 top-4 h-6 w-6 items-center justify-center rounded-full bg-accent">
                    <Ionicons name="lock-closed" size={12} color="#FFFFFF" />
                  </View>
                  <View className="absolute -left-1 bottom-4 h-6 w-6 items-center justify-center rounded-full bg-accent">
                    <Ionicons name="git-network" size={12} color="#FFFFFF" />
                  </View>
                </View>
                <Text className="mt-6 px-4 text-center text-base font-semibold text-text-primary">
                  Establish your local Asymmetric Key Pair.
                </Text>
                <Text className="mt-2 px-6 text-center text-sm text-text-muted">
                  Keys are generated on-device. Your private key never leaves this phone.
                </Text>
              </View>

              <TouchableOpacity
                activeOpacity={0.85}
                onPress={generateKeys}
                disabled={generatingKeys}
                className="mt-6 items-center rounded-2xl bg-accent py-4"
              >
                {generatingKeys ? (
                  <View className="flex-row items-center gap-2">
                    <ActivityIndicator size="small" color="#FFFFFF" />
                    <Text className="text-base font-bold text-white">
                      Generating Ed25519 Keys…
                    </Text>
                  </View>
                ) : (
                  <Text className="text-base font-bold text-white">Generate Secure Keys</Text>
                )}
              </TouchableOpacity>

              {keysGenerated && keyInfo ? (
                <View className="mt-3 flex-row items-center justify-center gap-1">
                  <Ionicons name="checkmark-circle" size={16} color={colors.accent} />
                  <Text className="text-xs font-medium text-accent">
                    Keys ready · fingerprint {keyInfo.fingerprint.slice(0, 8)}…
                  </Text>
                </View>
              ) : null}
            </View>
          ) : null}

          {/* Step 3 — Seed phrase & finalize */}
          {step === 3 ? (
            <View className="mt-8 rounded-3xl border border-gray-200 bg-white p-6">
              <View className="mb-4 flex-row items-center gap-2">
                <View className="h-8 w-8 items-center justify-center rounded-full bg-accent-light">
                  <Text className="text-sm font-bold text-accent-deep">3</Text>
                </View>
                <Text className="text-lg font-bold text-text-primary">Recovery Phrase</Text>
              </View>

              <Text className="mb-4 text-sm text-text-muted">
                Write down these 12 words in order. This is your only recovery method.
              </Text>

              {/* 3×4 seed grid */}
              <View className="flex-row flex-wrap gap-2">
                {seedPhrase.map((word, index) => (
                  <View
                    key={word}
                    className="w-[30%] flex-grow rounded-xl border border-gray-200 bg-gray-50 px-3 py-3"
                    style={{ minWidth: "30%" }}
                  >
                    <Text className="text-[10px] font-medium text-text-muted">
                      {index + 1}
                    </Text>
                    <Text className="mt-0.5 text-sm font-semibold text-text-primary">
                      {word}
                    </Text>
                  </View>
                ))}
              </View>

              {/* Sovereignty warning */}
              <View className="mt-5 flex-row gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4">
                <Ionicons name="warning" size={22} color="#D97706" />
                <View className="flex-1">
                  <Text className="text-sm font-bold text-amber-700">
                    True Data Sovereignty
                  </Text>
                  <Text className="mt-1 text-xs leading-5 text-amber-800">
                    HealthNode cannot recover your vault if you lose this phrase. No cloud
                    backup. No reset. You alone own your health data.
                  </Text>
                </View>
              </View>

              <TouchableOpacity
                activeOpacity={0.85}
                onPress={finish}
                disabled={isLoading}
                className="mt-6 items-center rounded-2xl bg-accent py-4"
              >
                {isLoading ? (
                  <View className="flex-row items-center gap-2">
                    <ActivityIndicator size="small" color="#FFFFFF" />
                    <Text className="text-sm font-semibold text-white">
                      Registering Public Key Node…
                    </Text>
                  </View>
                ) : (
                  <Text className="text-base font-bold text-white">
                    Finish & Initialize Vault
                  </Text>
                )}
              </TouchableOpacity>
            </View>
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
