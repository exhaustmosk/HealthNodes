import { Ionicons } from "@expo/vector-icons";
import { useQueryClient } from "@tanstack/react-query";
import * as DocumentPicker from "expo-document-picker";
import * as ImagePicker from "expo-image-picker";
import { useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { EmptyState, LoadingState } from "@/components/QueryStates";
import { useAuth } from "@/context/AuthContext";
import { colors } from "@/constants/theme";
import { useAddGraphLeaf, useVaultCategories, qk } from "@/hooks/useHealthData";
import { isIngestConfigured } from "@/lib/config";
import { generateDEK } from "@/lib/envelope";
import type { VaultCategory } from "@/lib/models";
import {
  analyzeDocument,
  IngestionError,
  type AnalyzedRecordItem,
  type DocumentAnalysis,
  type PickedDocument,
} from "@/services/ingestion";
import { ensurePMK } from "@/services/keys";
import { createVaultRecord, uploadVaultDocument } from "@/services/vault";

type UploadVaultScreenProps = {
  onBack?: () => void;
};

type Phase = "idle" | "scanning" | "batch-form" | "done";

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

function newManualItem(categorySlug: string): AnalyzedRecordItem {
  return {
    id: `manual-${Date.now()}`,
    categorySlug,
    title: "",
    subtitle: "",
    provider: "",
    summary: "",
    tags: [],
    sectionLabel: "Manual entry",
    included: true,
  };
}

const SLUG_LABELS: Record<string, string> = {
  rx: "Prescription",
  lab: "Lab Report",
  allergy: "Allergy",
  insurance: "Insurance",
  imaging: "Imaging",
  timeline: "Timeline",
};

export default function UploadVaultScreen({ onBack }: UploadVaultScreenProps) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const { data: categories, isLoading } = useVaultCategories();
  const addLeaf = useAddGraphLeaf();

  const [phase, setPhase] = useState<Phase>("idle");
  const [analysis, setAnalysis] = useState<DocumentAnalysis | null>(null);
  const [items, setItems] = useState<AnalyzedRecordItem[]>([]);
  const [pickedFile, setPickedFile] = useState<PickedDocument | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedCount, setSavedCount] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const includedCount = items.filter((i) => i.included).length;

  const resetAll = () => {
    setAnalysis(null);
    setItems([]);
    setPickedFile(null);
    setSavedCount(0);
    setError(null);
    setPhase("idle");
  };

  const updateItem = (id: string, patch: Partial<AnalyzedRecordItem>) => {
    setItems((prev) => prev.map((i) => (i.id === id ? { ...i, ...patch } : i)));
  };

  const applyAnalysis = (result: DocumentAnalysis) => {
    setAnalysis(result);
    setItems(result.items.map((i) => ({ ...i })));
    setPhase("batch-form");
  };

  const runAnalysis = async (file: PickedDocument) => {
    if (!user?.id) {
      setError("You must be signed in to import documents.");
      return;
    }
    setError(null);
    setPickedFile(file);
    setPhase("scanning");
    try {
      const result = await analyzeDocument(file, user.id);
      applyAnalysis(result);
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
    setPickedFile(null);
    setAnalysis(null);
    setItems([newManualItem(categories?.[0]?.slug ?? "rx")]);
    setPhase("batch-form");
  };

  const submitBatch = async () => {
    if (!user?.id || !categories?.length) {
      setError("You must be signed in with an initialized vault.");
      return;
    }

    const toSave = items.filter((i) => i.included);
    if (toSave.length === 0) {
      setError("Include at least one record.");
      return;
    }
    if (toSave.some((i) => !i.title.trim())) {
      setError("Every included record needs a title.");
      return;
    }

    setError(null);
    setSaving(true);

    try {
      await ensurePMK();
      const dek = generateDEK();
      let attachment = null;
      let fileNonce: string | null = null;

      if (pickedFile) {
        const uploaded = await uploadVaultDocument(user.id, pickedFile, dek);
        attachment = uploaded.attachment;
        fileNonce = uploaded.fileNonce;
      }

      let saved = 0;
      for (const item of toSave) {
        const category = categories.find((c) => c.slug === item.categorySlug);
        if (!category) continue;

        await createVaultRecord({
          userId: user.id,
          categoryId: category.id,
          title: item.title.trim(),
          subtitle: item.subtitle.trim(),
          provider: item.provider.trim(),
          recordDate: todayISO(),
          tags: item.tags,
          summary: item.summary.trim() || analysis?.items.find((x) => x.id === item.id)?.summary || "",
          attachment,
          fileNonce,
          dek,
        });

        if (item.categorySlug === "rx") {
          addLeaf.mutate({ label: item.title.trim(), nodeType: "Medication" });
        }
        saved += 1;
      }

      await qc.invalidateQueries({ queryKey: qk.vault(user.id) });
      await qc.invalidateQueries({ queryKey: qk.snapshot(user.id) });
      await qc.invalidateQueries({ queryKey: qk.graph(user.id) });

      setSavedCount(saved);
      setSaving(false);
      setPhase("done");
    } catch (e) {
      setSaving(false);
      setError(
        e instanceof Error
          ? `Couldn't save records: ${e.message}`
          : "Couldn't save records. Try again.",
      );
    }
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

        <Text className="text-2xl font-bold text-text-primary">Add to Health Vault</Text>
        <Text className="mt-1 text-sm text-text-muted">
          Upload a clinical PDF — AI extracts prescriptions, labs, allergies, and more in one pass.
        </Text>

        {isLoading ? (
          <LoadingState label="Preparing vault…" />
        ) : !categories || categories.length === 0 ? (
          <View className="mt-8">
            <EmptyState message="No vault categories found. Re-open the app to initialize your vault." />
          </View>
        ) : (
          <>
            {phase === "idle" ? (
              <View className="mt-8">
                <View className="items-center justify-center rounded-3xl border-2 border-dashed border-accent/40 bg-accent-light/40 px-6 py-10">
                  <View className="h-16 w-16 items-center justify-center rounded-full bg-accent-light">
                    <Ionicons name="document-text-outline" size={34} color={colors.accent} />
                  </View>
                  <Text className="mt-4 text-center text-base font-semibold text-text-primary">
                    Import a Clinical Document Bundle
                  </Text>
                  <Text className="mt-1 text-center text-sm text-text-muted">
                    One PDF can populate prescriptions, labs, allergies & more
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
                      <Text className="font-bold">EXPO_PUBLIC_INGEST_API_URL</Text> in .env,
                      or use “Enter manually”.
                    </Text>
                  </View>
                ) : null}

                <View className="mt-5 gap-3">
                  <SourceButton icon="camera-outline" label="Scan with Camera" onPress={scanWithCamera} primary />
                  <SourceButton icon="cloud-upload-outline" label="Upload PDF or Image" onPress={pickPdfOrImage} />
                  <SourceButton icon="images-outline" label="Pick from Photos" onPress={pickFromGallery} />
                </View>

                <TouchableOpacity activeOpacity={0.7} onPress={startManualEntry} className="mt-4 items-center py-2">
                  <Text className="text-sm font-medium text-text-muted">Enter manually instead</Text>
                </TouchableOpacity>
              </View>
            ) : null}

            {phase === "scanning" ? (
              <View className="mt-8 rounded-3xl border border-gray-200 bg-white p-8">
                <ActivityIndicator size="large" color={colors.accent} />
                <Text className="mt-5 text-center text-sm font-semibold text-text-primary">
                  Reading your document…
                </Text>
                <Text className="mt-2 text-center text-xs text-text-muted">
                  Splitting sections · Extracting Rx, labs, allergies · Building vault records
                </Text>
              </View>
            ) : null}

            {phase === "batch-form" ? (
              <View className="mt-8">
                {analysis ? (
                  <View className="mb-4 rounded-2xl border border-accent/25 bg-accent-light/40 p-4">
                    <View className="flex-row items-center gap-2">
                      <Ionicons name="sparkles" size={16} color={colors.accentDeep} />
                      <Text className="text-sm font-semibold text-accent-deep">
                        {analysis.isComposite
                          ? `${items.length} records detected`
                          : `Detected: ${analysis.documentType.replace(/_/g, " ")}`}
                      </Text>
                    </View>
                    <Text className="mt-1 text-xs text-text-secondary">
                      {analysis.usedOcr ? "OCR · " : ""}
                      {analysis.usedMock ? "Offline rules · " : "AI extracted · "}
                      {analysis.extractedChars} chars · Review each item, then save all at once.
                    </Text>
                  </View>
                ) : null}

                {pickedFile ? (
                  <View className="mb-4 flex-row items-center gap-3 rounded-2xl border border-hairline bg-surface-muted px-4 py-3">
                    <View className="h-9 w-9 items-center justify-center rounded-lg bg-accent-light">
                      <Ionicons
                        name={pickedFile.mimeType.includes("pdf") ? "document-text-outline" : "image-outline"}
                        size={18}
                        color={colors.accentDeep}
                      />
                    </View>
                    <View className="flex-1">
                      <Text className="text-sm font-semibold text-text-primary" numberOfLines={1}>
                        {pickedFile.name}
                      </Text>
                      <Text className="text-xs text-text-muted">
                        Original PDF attached to all saved records
                      </Text>
                    </View>
                  </View>
                ) : null}

                <Text className="text-xs font-semibold uppercase tracking-wider text-text-muted">
                  Records to save ({includedCount}/{items.length})
                </Text>

                <View className="mt-3 gap-4">
                  {items.map((item, index) => (
                    <RecordBatchCard
                      key={item.id}
                      index={index}
                      item={item}
                      categories={categories}
                      onChange={(patch) => updateItem(item.id, patch)}
                    />
                  ))}
                </View>

                {error ? (
                  <Text className="mt-3 text-sm font-medium text-red-500">{error}</Text>
                ) : null}

                <Pressable
                  onPress={submitBatch}
                  disabled={saving || includedCount === 0}
                  className={`mt-6 w-full flex-row items-center justify-center gap-2 rounded-2xl py-4 active:opacity-90 ${
                    saving || includedCount === 0 ? "bg-accent/60" : "bg-accent"
                  }`}
                >
                  <Ionicons name="lock-closed" size={16} color="#FFFFFF" />
                  <Text className="text-sm font-bold text-white">
                    {saving
                      ? "Encrypting & saving…"
                      : `Save ${includedCount} Record${includedCount !== 1 ? "s" : ""} to Vault`}
                  </Text>
                </Pressable>

                <TouchableOpacity activeOpacity={0.7} onPress={resetAll} className="mt-3 items-center py-2">
                  <Text className="text-sm font-medium text-text-muted">Cancel</Text>
                </TouchableOpacity>
              </View>
            ) : null}

            {phase === "done" ? (
              <View className="mt-8">
                <View className="rounded-3xl border border-accent/25 bg-accent-light/40 p-6">
                  <View className="flex-row items-center gap-2">
                    <Ionicons name="checkmark-circle" size={24} color={colors.accentDeep} />
                    <Text className="text-lg font-bold text-accent-deep">
                      {savedCount} record{savedCount !== 1 ? "s" : ""} added
                    </Text>
                  </View>
                  <Text className="mt-2 text-sm text-text-secondary">
                    {savedCount} item{savedCount !== 1 ? "s were" : " was"} encrypted and stored in the
                    correct vault categories
                    {pickedFile ? " with the original document attached" : ""}. Run the Clinical Safety
                    Agent and Fraud Pattern Daemon to verify your records.
                  </Text>
                </View>

                <TouchableOpacity
                  activeOpacity={0.85}
                  onPress={resetAll}
                  className="mt-5 items-center rounded-2xl border border-gray-200 bg-white py-4"
                >
                  <Text className="text-sm font-semibold text-text-secondary">Add Another Document</Text>
                </TouchableOpacity>
              </View>
            ) : null}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function RecordBatchCard({
  item,
  index,
  categories,
  onChange,
}: {
  item: AnalyzedRecordItem;
  index: number;
  categories: VaultCategory[];
  onChange: (patch: Partial<AnalyzedRecordItem>) => void;
}) {
  const [tagsStr, setTagsStr] = useState(item.tags.join(", "));

  return (
    <View
      className={`rounded-2xl border p-4 ${
        item.included ? "border-accent/30 bg-white" : "border-hairline bg-surface-muted opacity-60"
      }`}
    >
      <View className="flex-row items-center justify-between">
        <View className="flex-1 pr-2">
          <Text className="text-[10px] font-bold uppercase tracking-wider text-accent">
            {item.sectionLabel || `Record ${index + 1}`}
          </Text>
          <Text className="text-xs text-text-muted">
            → {SLUG_LABELS[item.categorySlug] ?? item.categorySlug}
          </Text>
        </View>
        <View className="flex-row items-center gap-2">
          <Text className="text-xs text-text-muted">Include</Text>
          <Switch
            value={item.included}
            onValueChange={(v) => onChange({ included: v })}
            trackColor={{ false: colors.hairline, true: colors.accent }}
          />
        </View>
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-2 py-3">
        {categories.map((cat) => {
          const active = cat.slug === item.categorySlug;
          return (
            <TouchableOpacity
              key={cat.id}
              activeOpacity={0.8}
              onPress={() => onChange({ categorySlug: cat.slug })}
              className={`flex-row items-center gap-1.5 rounded-full border px-3 py-2 ${
                active ? "border-accent bg-accent-light" : "border-gray-200 bg-white"
              }`}
            >
              <Ionicons
                name={cat.icon}
                size={14}
                color={active ? colors.accentDeep : colors.textMuted}
              />
              <Text
                className={`text-xs font-semibold ${active ? "text-accent-deep" : "text-text-muted"}`}
              >
                {cat.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      <FormField label="Title" value={item.title} onChange={(v) => onChange({ title: v })} placeholder="Medication or test name" />
      <FormField label="Detail" value={item.subtitle} onChange={(v) => onChange({ subtitle: v })} placeholder="Dosage, severity, etc." />
      <FormField label="Provider" value={item.provider} onChange={(v) => onChange({ provider: v })} placeholder="Dr. or facility" />
      <FormField
        label="Tags"
        value={tagsStr}
        onChange={(v) => {
          setTagsStr(v);
          onChange({
            tags: v
              .split(",")
              .map((t) => t.trim())
              .filter(Boolean),
          });
        }}
        placeholder="Cardiology, BP"
      />
    </View>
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
      <Ionicons name={icon} size={18} color={primary ? "#FFFFFF" : colors.accentDeep} />
      <Text className={`text-sm font-bold ${primary ? "text-white" : "text-accent-deep"}`}>{label}</Text>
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
    <View className="mt-3">
      <Text className="text-xs font-semibold uppercase tracking-wider text-text-muted">{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={colors.textMuted}
        className="mt-2 rounded-2xl border border-gray-200 bg-white px-4 py-3 text-sm text-text-primary"
      />
    </View>
  );
}
