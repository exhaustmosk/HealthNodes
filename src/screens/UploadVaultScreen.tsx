import { Ionicons } from "@expo/vector-icons";
import * as DocumentPicker from "expo-document-picker";
import * as ImagePicker from "expo-image-picker";
import { useState } from "react";
import {
  ActivityIndicator,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { EmptyState, LoadingState } from "@/components/QueryStates";
import { useAuth } from "@/context/AuthContext";
import { colors } from "@/constants/theme";
import {
  useAddGraphLeaf,
  useCreateRecord,
  useVaultCategories,
} from "@/hooks/useHealthData";
import { isIngestConfigured } from "@/lib/config";
import {
  analyzeDocument,
  IngestionError,
  type AnalyzedDocument,
  type PickedDocument,
} from "@/services/ingestion";
import type { VaultCategory } from "@/lib/models";

type UploadVaultScreenProps = {
  onBack?: () => void;
};

type Phase = "idle" | "scanning" | "form" | "done";

function todayISO(): string {
  return new Date().toISOString().slice(0, 10);
}

function nameFromUri(uri: string, fallback: string): string {
  const last = uri.split("/").pop();
  return last && last.includes(".") ? last : fallback;
}

function mimeFromName(name: string): string {
  const ext = name.split(".").pop()?.toLowerCase();
  if (ext === "pdf") return "application/pdf";
  if (ext === "png") return "image/png";
  if (ext === "webp") return "image/webp";
  return "image/jpeg";
}

export default function UploadVaultScreen({ onBack }: UploadVaultScreenProps) {
  const { user } = useAuth();
  const { data: categories, isLoading } = useVaultCategories();
  const createRecord = useCreateRecord();
  const addLeaf = useAddGraphLeaf();

  const [phase, setPhase] = useState<Phase>("idle");
  const [createdTitle, setCreatedTitle] = useState("");
  const [analysis, setAnalysis] = useState<AnalyzedDocument | null>(null);

  // Form fields
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [subtitle, setSubtitle] = useState("");
  const [provider, setProvider] = useState("");
  const [recordDate, setRecordDate] = useState(todayISO());
  const [tagsStr, setTagsStr] = useState("");
  const [error, setError] = useState<string | null>(null);

  const selectedCategory: VaultCategory | null =
    categories?.find((c) => c.id === categoryId) ?? null;

  const resetForm = () => {
    setTitle("");
    setSubtitle("");
    setProvider("");
    setTagsStr("");
    setRecordDate(todayISO());
    setCategoryId(null);
    setAnalysis(null);
  };

  const applyAnalysis = (result: AnalyzedDocument) => {
    const match =
      categories?.find((c) => c.slug === result.categorySlug) ??
      categories?.[0] ??
      null;
    setCategoryId(match?.id ?? null);
    setTitle(result.title);
    setSubtitle(result.subtitle);
    setProvider(result.provider);
    setTagsStr(result.tags.join(", "));
    setRecordDate(todayISO());
    setAnalysis(result);
  };

  const runAnalysis = async (file: PickedDocument) => {
    if (!user?.id) {
      setError("You must be signed in to import documents.");
      return;
    }
    setError(null);
    setPhase("scanning");
    try {
      const result = await analyzeDocument(file, user.id);
      applyAnalysis(result);
      setPhase("form");
    } catch (e) {
      setError(
        e instanceof IngestionError || e instanceof Error
          ? e.message
          : "Could not analyze the document.",
      );
      setPhase("idle");
    }
  };

  const pickPdfOrImage = async () => {
    try {
      const res = await DocumentPicker.getDocumentAsync({
        type: ["application/pdf", "image/*"],
        copyToCacheDirectory: true,
        multiple: false,
      });
      if (res.canceled || !res.assets?.length) return;
      const asset = res.assets[0];
      const name = asset.name ?? nameFromUri(asset.uri, "document.pdf");
      await runAnalysis({
        uri: asset.uri,
        name,
        mimeType: asset.mimeType ?? mimeFromName(name),
      });
    } catch {
      setError("Couldn't open the file picker. Try again.");
    }
  };

  const pickFromGallery = async () => {
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        setError("Photo library permission is required to pick an image.");
        return;
      }
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        quality: 0.85,
      });
      if (res.canceled || !res.assets?.length) return;
      const asset = res.assets[0];
      const name = asset.fileName ?? nameFromUri(asset.uri, "photo.jpg");
      await runAnalysis({
        uri: asset.uri,
        name,
        mimeType: asset.mimeType ?? mimeFromName(name),
      });
    } catch {
      setError("Couldn't open your photo library. Try again.");
    }
  };

  const scanWithCamera = async () => {
    try {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        setError("Camera permission is required to scan a document.");
        return;
      }
      const res = await ImagePicker.launchCameraAsync({
        mediaTypes: ["images"],
        quality: 0.85,
      });
      if (res.canceled || !res.assets?.length) return;
      const asset = res.assets[0];
      const name = asset.fileName ?? nameFromUri(asset.uri, "scan.jpg");
      await runAnalysis({
        uri: asset.uri,
        name,
        mimeType: asset.mimeType ?? mimeFromName(name),
      });
    } catch {
      setError("Couldn't open the camera. Try again.");
    }
  };

  const startManualEntry = () => {
    setError(null);
    resetForm();
    setCategoryId(categories?.[0]?.id ?? null);
    setPhase("form");
  };

  const pickCategory = (cat: VaultCategory) => setCategoryId(cat.id);

  const submit = () => {
    if (!categoryId) {
      setError("Pick a category for this record.");
      return;
    }
    if (!title.trim()) {
      setError("Give the record a title.");
      return;
    }
    setError(null);
    const tags = tagsStr
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);

    createRecord.mutate(
      {
        categoryId,
        title: title.trim(),
        subtitle: subtitle.trim(),
        provider: provider.trim(),
        recordDate: /^\d{4}-\d{2}-\d{2}$/.test(recordDate) ? recordDate : undefined,
        tags,
        summary: analysis?.summary ?? "",
      },
      {
        onSuccess: () => {
          if (selectedCategory?.slug === "rx") {
            addLeaf.mutate({ label: title.trim(), nodeType: "Medication" });
          }
          setCreatedTitle(title.trim());
          setPhase("done");
        },
        onError: () => setError("Could not save the record. Try again."),
      },
    );
  };

  const reset = () => {
    resetForm();
    setCreatedTitle("");
    setError(null);
    setPhase("idle");
  };

  return (
    <SafeAreaView className="flex-1 bg-white" edges={["top", "left", "right"]}>
      <ScrollView
        contentContainerClassName="px-6 pb-10 pt-4"
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {onBack ? (
          <TouchableOpacity
            activeOpacity={0.7}
            onPress={onBack}
            className="mb-4 h-10 w-10 items-center justify-center rounded-full border border-gray-200 bg-white"
          >
            <Ionicons name="arrow-back" size={20} color={colors.textPrimary} />
          </TouchableOpacity>
        ) : null}

        <Text className="text-2xl font-bold text-text-primary">
          Add to Health Vault
        </Text>
        <Text className="mt-1 text-sm text-text-muted">
          Scan or import a document — the AI reads it and fills in the details.
        </Text>

        {isLoading ? (
          <LoadingState label="Preparing vault…" />
        ) : !categories || categories.length === 0 ? (
          <View className="mt-8">
            <EmptyState message="No vault categories found. Re-open the app to initialize your vault." />
          </View>
        ) : (
          <>
            {/* Idle — source chooser */}
            {phase === "idle" ? (
              <View className="mt-8">
                <View className="items-center justify-center rounded-3xl border-2 border-dashed border-accent/40 bg-accent-light/40 px-6 py-10">
                  <View className="h-16 w-16 items-center justify-center rounded-full bg-accent-light">
                    <Ionicons name="document-text-outline" size={34} color={colors.accent} />
                  </View>
                  <Text className="mt-4 text-center text-base font-semibold text-text-primary">
                    Import a Prescription, Lab Report, or Scan
                  </Text>
                  <Text className="mt-1 text-center text-sm text-text-muted">
                    PDF or photo · medications & details auto-filled
                  </Text>
                </View>

                {error ? (
                  <View className="mt-4 rounded-2xl border border-red-200 bg-red-50 p-3">
                    <Text className="text-sm font-medium text-red-600">{error}</Text>
                  </View>
                ) : null}

                {!isIngestConfigured ? (
                  <View className="mt-4 rounded-2xl border border-amber-300 bg-amber-50 p-3">
                    <Text className="text-xs leading-5 text-amber-800">
                      Document AI backend not configured. Set{" "}
                      <Text className="font-bold">EXPO_PUBLIC_INGEST_API_URL</Text> in
                      .env to your PC&apos;s LAN IP, or use “Enter manually”.
                    </Text>
                  </View>
                ) : null}

                <View className="mt-5 gap-3">
                  <SourceButton
                    icon="camera-outline"
                    label="Scan with Camera"
                    onPress={scanWithCamera}
                    primary
                  />
                  <SourceButton
                    icon="cloud-upload-outline"
                    label="Upload PDF or Image"
                    onPress={pickPdfOrImage}
                  />
                  <SourceButton
                    icon="images-outline"
                    label="Pick from Photos"
                    onPress={pickFromGallery}
                  />
                </View>

                <TouchableOpacity
                  activeOpacity={0.7}
                  onPress={startManualEntry}
                  className="mt-4 items-center py-2"
                >
                  <Text className="text-sm font-medium text-text-muted">
                    Enter manually instead
                  </Text>
                </TouchableOpacity>

                <View className="mt-6 rounded-2xl border border-gray-200 bg-gray-50 p-4">
                  <Text className="text-xs leading-5 text-text-muted">
                    Your file is sent to your own AI backend, which extracts
                    medications, providers, and diagnoses. You review and confirm
                    every field before it is saved to your vault.
                  </Text>
                </View>
              </View>
            ) : null}

            {/* Scanning / analyzing */}
            {phase === "scanning" ? (
              <View className="mt-8 rounded-3xl border border-gray-200 bg-white p-8">
                <ActivityIndicator size="large" color={colors.accent} />
                <Text className="mt-5 text-center text-sm font-semibold text-text-primary">
                  Reading your document…
                </Text>
                <Text className="mt-2 text-center text-xs text-text-muted">
                  Extracting text · Classifying · Pulling medical entities
                </Text>
              </View>
            ) : null}

            {/* Editable record form */}
            {phase === "form" ? (
              <View className="mt-8">
                {analysis ? (
                  <View className="mb-4 rounded-2xl border border-accent/25 bg-accent-light/40 p-4">
                    <View className="flex-row items-center gap-2">
                      <Ionicons name="sparkles" size={16} color={colors.accentDeep} />
                      <Text className="text-sm font-semibold text-accent-deep">
                        Detected: {analysis.documentType.replace(/_/g, " ")}
                      </Text>
                    </View>
                    <Text className="mt-1 text-xs text-text-secondary">
                      {analysis.usedOcr ? "Read via OCR · " : ""}
                      {analysis.usedMock ? "Offline rules · " : "AI extracted · "}
                      {analysis.extractedChars} chars · Review and confirm below.
                    </Text>
                  </View>
                ) : (
                  <View className="mb-2 flex-row items-center gap-2">
                    <Ionicons name="create-outline" size={16} color={colors.accentDeep} />
                    <Text className="text-sm font-semibold text-accent-deep">
                      New record
                    </Text>
                  </View>
                )}

                <Text className="mt-2 text-xs font-semibold uppercase tracking-wider text-text-muted">
                  Category
                </Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerClassName="gap-2 py-2"
                >
                  {categories.map((cat) => {
                    const active = cat.id === categoryId;
                    return (
                      <TouchableOpacity
                        key={cat.id}
                        activeOpacity={0.8}
                        onPress={() => pickCategory(cat)}
                        className={`flex-row items-center gap-1.5 rounded-full border px-3 py-2 ${
                          active
                            ? "border-accent bg-accent-light"
                            : "border-gray-200 bg-white"
                        }`}
                      >
                        <Ionicons
                          name={cat.icon}
                          size={14}
                          color={active ? colors.accentDeep : colors.textMuted}
                        />
                        <Text
                          className={`text-xs font-semibold ${
                            active ? "text-accent-deep" : "text-text-muted"
                          }`}
                        >
                          {cat.label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>

                <FormField label="Title" value={title} onChange={setTitle} placeholder="e.g., Lisinopril 10mg" />
                <FormField label="Detail" value={subtitle} onChange={setSubtitle} placeholder="e.g., 1 tablet · daily" />
                <FormField label="Provider" value={provider} onChange={setProvider} placeholder="e.g., Dr. Amit Patel" />
                <FormField label="Date (YYYY-MM-DD)" value={recordDate} onChange={setRecordDate} placeholder="2026-06-21" />
                <FormField label="Tags (comma separated)" value={tagsStr} onChange={setTagsStr} placeholder="Cardiology, BP" />

                {error ? (
                  <Text className="mt-3 text-sm font-medium text-red-500">{error}</Text>
                ) : null}

                <TouchableOpacity
                  activeOpacity={0.85}
                  onPress={submit}
                  disabled={createRecord.isPending}
                  className="mt-6 flex-row items-center justify-center gap-2 rounded-2xl bg-accent py-4"
                >
                  <Ionicons name="lock-closed" size={16} color="#FFFFFF" />
                  <Text className="text-sm font-bold text-white">
                    {createRecord.isPending ? "Encrypting & saving…" : "Encrypt & Add to Vault"}
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  activeOpacity={0.7}
                  onPress={reset}
                  className="mt-3 items-center py-2"
                >
                  <Text className="text-sm font-medium text-text-muted">Cancel</Text>
                </TouchableOpacity>
              </View>
            ) : null}

            {/* Success */}
            {phase === "done" ? (
              <View className="mt-8">
                <View className="rounded-3xl border border-accent/25 bg-accent-light/40 p-6">
                  <View className="flex-row items-center gap-2">
                    <Ionicons name="checkmark-circle" size={24} color={colors.accentDeep} />
                    <Text className="text-lg font-bold text-accent-deep">Added to Vault</Text>
                  </View>
                  <Text className="mt-2 text-sm text-text-secondary">
                    “{createdTitle}” was encrypted and merged into your{" "}
                    {selectedCategory?.label ?? "vault"}.
                  </Text>
                </View>

                <TouchableOpacity
                  activeOpacity={0.85}
                  onPress={reset}
                  className="mt-5 items-center rounded-2xl border border-gray-200 bg-white py-4"
                >
                  <Text className="text-sm font-semibold text-text-secondary">
                    Add Another Document
                  </Text>
                </TouchableOpacity>
              </View>
            ) : null}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function SourceButton({
  icon,
  label,
  onPress,
  primary,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress: () => void;
  primary?: boolean;
}) {
  return (
    <TouchableOpacity
      activeOpacity={0.85}
      onPress={onPress}
      className={`flex-row items-center justify-center gap-2 rounded-2xl py-4 ${
        primary ? "bg-accent" : "border border-gray-200 bg-white"
      }`}
    >
      <Ionicons
        name={icon}
        size={18}
        color={primary ? "#FFFFFF" : colors.accentDeep}
      />
      <Text
        className={`text-sm font-bold ${primary ? "text-white" : "text-accent-deep"}`}
      >
        {label}
      </Text>
    </TouchableOpacity>
  );
}

function FormField({
  label,
  value,
  onChange,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
}) {
  return (
    <View className="mt-4">
      <Text className="text-xs font-semibold uppercase tracking-wider text-text-muted">
        {label}
      </Text>
      <TextInput
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={colors.textMuted}
        className="mt-2 rounded-2xl border border-gray-200 bg-white px-4 py-3.5 text-base text-text-primary"
      />
    </View>
  );
}
