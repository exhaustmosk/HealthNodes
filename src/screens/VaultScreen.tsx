import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  LayoutAnimation,
  Platform,
  Text,
  TextInput,
  TouchableOpacity,
  UIManager,
  View,
} from "react-native";

import { CategoryRow } from "@/components/CategoryRow";
import { EmptyState, ErrorState, LoadingState } from "@/components/QueryStates";
import { getQueryErrorMessage } from "@/lib/errors";
import { ScreenShell } from "@/components/ScreenShell";
import { colors } from "@/constants/theme";
import { useDeleteRecord, useVaultCategories } from "@/hooks/useHealthData";
import { downloadDecryptedDocument } from "@/services/vault";
import { openLocalDocument, shareLocalDocument } from "@/lib/openDocument";
import type { VaultCategory, VaultRecord, VaultRecordStatus } from "@/lib/models";

function formatBytes(bytes: number | null): string {
  if (bytes == null) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}


if (
  Platform.OS === "android" &&
  UIManager.setLayoutAnimationEnabledExperimental
) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

type ViewMode = "categories" | "category" | "record";

const STATUS_STYLES: Record<
  VaultRecordStatus,
  { bg: string; text: string; label: string }
> = {
  verified: { bg: "bg-accent-light", text: "text-accent-deep", label: "Verified" },
  pending: { bg: "bg-amber-light", text: "text-amber", label: "Pending" },
  expired: { bg: "bg-surface-muted", text: "text-text-muted", label: "Expired" },
};

const MENU_ITEMS = [
  { id: "upload", label: "Upload Document", icon: "cloud-upload-outline" as const },
  { id: "consent", label: "Consent Registry", icon: "shield-checkmark-outline" as const },
  { id: "sync", label: "Sync Vault", icon: "refresh-outline" as const },
  { id: "export", label: "Export Records", icon: "download-outline" as const },
  { id: "help", label: "Help & Support", icon: "help-circle-outline" as const },
];

function StatusBadge({ status }: { status: VaultRecordStatus }) {
  const s = STATUS_STYLES[status];
  return (
    <View className={`rounded-full px-2.5 py-1 ${s.bg}`}>
      <Text className={`text-[10px] font-bold uppercase ${s.text}`}>{s.label}</Text>
    </View>
  );
}

function ActionBanner({ message, onDismiss }: { message: string; onDismiss: () => void }) {
  return (
    <View className="mb-4 flex-row items-center justify-between rounded-2xl border border-accent/20 bg-accent-light px-4 py-3">
      <Text className="flex-1 text-sm font-medium text-accent-deep">{message}</Text>
      <TouchableOpacity onPress={onDismiss} activeOpacity={0.7}>
        <Ionicons name="close" size={18} color={colors.accentDeep} />
      </TouchableOpacity>
    </View>
  );
}

function RecordRow({
  record,
  onPress,
}: {
  record: VaultRecord;
  onPress: () => void;
}) {
  return (
    <TouchableOpacity
      activeOpacity={0.75}
      onPress={onPress}
      className="rounded-2xl border border-hairline bg-surface px-4 py-4"
    >
      <View className="flex-row items-start justify-between">
        <View className="flex-1 pr-3">
          <Text className="text-base font-semibold text-text-primary">
            {record.title}
          </Text>
          <Text className="mt-0.5 text-sm text-text-secondary">
            {record.subtitle}
          </Text>
          <Text className="mt-1 text-xs text-text-muted">
            {record.provider} · {record.date}
          </Text>
        </View>
        <StatusBadge status={record.status} />
      </View>
      <View className="mt-2 flex-row items-center gap-3">
        {record.encrypted ? (
          <View className="flex-row items-center gap-1">
            <Ionicons name="lock-closed" size={12} color={colors.accent} />
            <Text className="text-[10px] font-medium text-accent">E2EE sealed</Text>
          </View>
        ) : null}
        {record.attachment ? (
          <View className="flex-row items-center gap-1">
            <Ionicons name="attach" size={13} color={colors.textMuted} />
            <Text className="text-[10px] font-medium text-text-muted">
              Original on file
            </Text>
          </View>
        ) : null}
      </View>
    </TouchableOpacity>
  );
}

function RecordDetailView({
  record,
  categoryLabel,
  onBack,
  onAction,
  onDelete,
  deleting,
}: {
  record: VaultRecord;
  categoryLabel: string;
  onBack: () => void;
  onAction: (msg: string) => void;
  onDelete: () => void;
  deleting: boolean;
}) {
  const [busy, setBusy] = useState<null | "open" | "download" | "share">(null);
  const attachment = record.attachment;

  const openDocument = async () => {
    if (!attachment) return;
    setBusy("open");
    try {
      const { uri, mimeType } = await downloadDecryptedDocument(record);
      await openLocalDocument(uri, mimeType);
    } catch (e) {
      onAction(
        e instanceof Error ? e.message : "Couldn't open the document.",
      );
    } finally {
      setBusy(null);
    }
  };

  const downloadDocument = async () => {
    if (!attachment) return;
    setBusy("download");
    try {
      const { uri, mimeType, fileName } = await downloadDecryptedDocument(record);
      await shareLocalDocument(uri, mimeType, `Save ${fileName}`);
    } catch (e) {
      onAction(
        e instanceof Error ? e.message : "Couldn't download the document.",
      );
    } finally {
      setBusy(null);
    }
  };

  const shareSecureLink = async () => {
    if (!attachment) {
      onAction("No original document is attached to this record.");
      return;
    }
    setBusy("share");
    try {
      const { uri, mimeType, fileName } = await downloadDecryptedDocument(record);
      await shareLocalDocument(uri, mimeType, `Share ${fileName}`);
      onAction("Decrypted document ready to share.");
    } catch (e) {
      onAction(e instanceof Error ? e.message : "Couldn't create a share link.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <View>
      <View className="flex-row items-center justify-between pt-2">
        <TouchableOpacity
          activeOpacity={0.7}
          onPress={onBack}
          className="h-10 w-10 items-center justify-center rounded-full bg-surface"
        >
          <Ionicons name="arrow-back" size={20} color={colors.textPrimary} />
        </TouchableOpacity>
        <Text className="text-base font-bold text-text-primary">Record Detail</Text>
        <View className="h-10 w-10" />
      </View>

      <View className="mt-6 rounded-3xl border border-hairline bg-surface p-5">
        <View className="flex-row items-start justify-between">
          <View className="flex-1 pr-3">
            <Text className="text-xs font-semibold uppercase tracking-wider text-text-muted">
              {categoryLabel}
            </Text>
            <Text className="mt-1 text-2xl font-bold text-text-primary">
              {record.title}
            </Text>
            <Text className="mt-1 text-sm text-text-secondary">{record.subtitle}</Text>
          </View>
          <StatusBadge status={record.status} />
        </View>

        <View className="my-4 h-px bg-hairline" />

        <View className="gap-3">
          <View className="flex-row justify-between">
            <Text className="text-sm text-text-muted">Provider</Text>
            <Text className="text-sm font-semibold text-text-primary">
              {record.provider}
            </Text>
          </View>
          <View className="flex-row justify-between">
            <Text className="text-sm text-text-muted">Date</Text>
            <Text className="text-sm font-semibold text-text-primary">
              {record.date}
            </Text>
          </View>
          <View className="flex-row justify-between">
            <Text className="text-sm text-text-muted">Encryption</Text>
            <Text className="text-sm font-semibold text-accent">
              {record.encrypted ? "E2EE Active" : "Not sealed"}
            </Text>
          </View>
        </View>

        <View className="mt-4 flex-row flex-wrap gap-2">
          {record.tags.map((tag) => (
            <View key={tag} className="rounded-full bg-accent-light px-3 py-1">
              <Text className="text-xs font-medium text-accent-deep">{tag}</Text>
            </View>
          ))}
        </View>

        <Text className="mt-4 text-sm leading-5 text-text-secondary">
          {record.summary}
        </Text>
      </View>

      {/* Original document */}
      {attachment ? (
        <View className="mt-5 rounded-3xl border border-hairline bg-surface p-5">
          <View className="flex-row items-center gap-3">
            <View className="h-11 w-11 items-center justify-center rounded-xl bg-accent-light">
              <Ionicons
                name={
                  attachment.mimeType.includes("pdf")
                    ? "document-text-outline"
                    : "image-outline"
                }
                size={20}
                color={colors.accentDeep}
              />
            </View>
            <View className="flex-1">
              <Text
                className="text-sm font-semibold text-text-primary"
                numberOfLines={1}
              >
                {attachment.fileName}
              </Text>
              <Text className="text-xs text-text-muted">
                Original document
                {attachment.fileSize ? ` · ${formatBytes(attachment.fileSize)}` : ""}
              </Text>
            </View>
          </View>

          <TouchableOpacity
            activeOpacity={0.85}
            onPress={openDocument}
            disabled={busy !== null}
            className="mt-4 flex-row items-center justify-center gap-2 rounded-2xl bg-accent py-3.5"
          >
            {busy === "open" ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <Ionicons name="eye-outline" size={18} color="#FFFFFF" />
            )}
            <Text className="text-sm font-bold text-white">
              {busy === "open" ? "Opening…" : "Open Document"}
            </Text>
          </TouchableOpacity>
        </View>
      ) : (
        <View className="mt-5 flex-row items-center gap-3 rounded-2xl border border-hairline bg-surface-muted px-4 py-4">
          <Ionicons name="document-outline" size={18} color={colors.textMuted} />
          <Text className="flex-1 text-xs text-text-muted">
            No original document attached. This record stores extracted details only.
          </Text>
        </View>
      )}

      <View className="mt-3 flex-row gap-3">
        <TouchableOpacity
          activeOpacity={0.8}
          onPress={downloadDocument}
          disabled={!attachment || busy !== null}
          className={`flex-1 flex-row items-center justify-center gap-2 rounded-2xl border border-hairline bg-surface py-3.5 ${
            !attachment ? "opacity-40" : ""
          }`}
        >
          {busy === "download" ? (
            <ActivityIndicator size="small" color={colors.textSecondary} />
          ) : (
            <Ionicons name="download-outline" size={18} color={colors.textSecondary} />
          )}
          <Text className="text-sm font-semibold text-text-secondary">
            {busy === "download" ? "Saving…" : "Download"}
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          activeOpacity={0.8}
          onPress={shareSecureLink}
          disabled={!attachment || busy !== null}
          className={`flex-1 flex-row items-center justify-center gap-2 rounded-2xl border border-hairline bg-surface py-3.5 ${
            !attachment ? "opacity-40" : ""
          }`}
        >
          {busy === "share" ? (
            <ActivityIndicator size="small" color={colors.textSecondary} />
          ) : (
            <Ionicons name="share-outline" size={18} color={colors.textSecondary} />
          )}
          <Text className="text-sm font-semibold text-text-secondary">
            {busy === "share" ? "Linking…" : "Share"}
          </Text>
        </TouchableOpacity>
      </View>

      <TouchableOpacity
        activeOpacity={0.85}
        onPress={onDelete}
        disabled={deleting}
        className="mt-3 flex-row items-center justify-center gap-2 rounded-2xl border border-red-200 bg-red-50 py-4"
      >
        {deleting ? (
          <ActivityIndicator size="small" color="#DC2626" />
        ) : (
          <Ionicons name="trash-outline" size={18} color="#DC2626" />
        )}
        <Text className="text-sm font-bold text-red-600">
          {deleting ? "Deleting…" : "Delete Record"}
        </Text>
      </TouchableOpacity>
    </View>
  );
}

function CategoryDetailView({
  category,
  searchQuery,
  sortMode,
  onBack,
  onRecordPress,
  onSort,
  sortLabel,
}: {
  category: VaultCategory;
  searchQuery: string;
  sortMode: "date" | "title" | "status";
  onBack: () => void;
  onRecordPress: (id: string) => void;
  onSort: () => void;
  sortLabel: string;
}) {
  const filtered = category.records
    .filter((r) => {
      if (!searchQuery.trim()) return true;
      const q = searchQuery.toLowerCase();
      return (
        r.title.toLowerCase().includes(q) ||
        r.subtitle.toLowerCase().includes(q) ||
        r.provider.toLowerCase().includes(q) ||
        r.tags.some((t) => t.toLowerCase().includes(q))
      );
    })
    .sort((a, b) => {
      if (sortMode === "title") return a.title.localeCompare(b.title);
      if (sortMode === "status") return a.status.localeCompare(b.status);
      return b.date.localeCompare(a.date);
    });

  return (
    <View>
      <View className="flex-row items-center justify-between pt-2">
        <TouchableOpacity
          activeOpacity={0.7}
          onPress={onBack}
          className="h-10 w-10 items-center justify-center rounded-full bg-surface"
        >
          <Ionicons name="arrow-back" size={20} color={colors.textPrimary} />
        </TouchableOpacity>
        <Text className="text-lg font-bold text-text-primary">{category.label}</Text>
        <TouchableOpacity
          activeOpacity={0.7}
          onPress={onSort}
          className="h-10 w-10 items-center justify-center rounded-full bg-surface"
        >
          <Ionicons name="swap-vertical-outline" size={20} color={colors.textSecondary} />
        </TouchableOpacity>
      </View>

      <Text className="mt-3 text-sm text-text-secondary">{category.description}</Text>

      <View className="mt-4 flex-row items-center justify-between">
        <Text className="text-sm font-semibold text-text-primary">
          {filtered.length} record{filtered.length !== 1 ? "s" : ""}
        </Text>
        <Text className="text-xs text-text-muted">Sort: {sortLabel}</Text>
      </View>

      <View className="mt-4 gap-3">
        {filtered.length > 0 ? (
          filtered.map((record) => (
            <RecordRow
              key={record.id}
              record={record}
              onPress={() => onRecordPress(record.id)}
            />
          ))
        ) : (
          <View className="rounded-2xl border border-hairline bg-surface-muted p-6">
            <Text className="text-center text-sm text-text-muted">
              No records match your search.
            </Text>
          </View>
        )}
      </View>
    </View>
  );
}

export default function VaultScreen() {
  const router = useRouter();
  const {
    data: categories,
    isLoading,
    isError,
    error,
    refetch,
    seedLoading,
  } = useVaultCategories();
  const deleteRecord = useDeleteRecord();
  const [view, setView] = useState<ViewMode>("categories");
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(null);
  const [selectedRecordId, setSelectedRecordId] = useState<string | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);
  const [sortMode, setSortMode] = useState<"date" | "title" | "status">("date");

  const cats = categories ?? [];

  const sortLabel =
    sortMode === "date" ? "Date" : sortMode === "title" ? "Title" : "Status";

  const filteredCategories = useMemo(() => {
    if (!searchQuery.trim() || view !== "categories") return cats;
    const q = searchQuery.toLowerCase();
    return cats.filter(
      (cat) =>
        cat.label.toLowerCase().includes(q) ||
        cat.records.some(
          (r) =>
            r.title.toLowerCase().includes(q) ||
            r.subtitle.toLowerCase().includes(q),
        ),
    );
  }, [cats, searchQuery, view]);

  const selectedCategory = cats.find((c) => c.id === selectedCategoryId) ?? null;
  const recordCtx = (() => {
    if (!selectedRecordId) return null;
    for (const cat of cats) {
      const record = cat.records.find((r) => r.id === selectedRecordId);
      if (record) return { record, category: cat };
    }
    return null;
  })();

  const animate = () =>
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);

  const showBanner = (msg: string) => {
    setBanner(msg);
    setMenuOpen(false);
  };

  const openCategory = (id: string) => {
    animate();
    setSelectedCategoryId(id);
    setView("category");
    setMenuOpen(false);
  };

  const openRecord = (id: string) => {
    animate();
    setSelectedRecordId(id);
    setView("record");
  };

  const goBack = () => {
    animate();
    if (view === "record") {
      setView("category");
      setSelectedRecordId(null);
    } else if (view === "category") {
      setView("categories");
      setSelectedCategoryId(null);
      setSearchQuery("");
    }
  };

  const toggleSearch = () => {
    setSearchOpen((v) => !v);
    if (searchOpen) setSearchQuery("");
  };

  const cycleSort = () => {
    const next =
      sortMode === "date" ? "title" : sortMode === "title" ? "status" : "date";
    setSortMode(next);
    showBanner(`Sorted by ${next === "date" ? "Date" : next === "title" ? "Title" : "Status"}`);
  };

  const confirmDelete = (record: VaultRecord) => {
    Alert.alert(
      "Delete record?",
      `"${record.title}"${
        record.attachment ? " and its stored document" : ""
      } will be permanently removed from your vault. This cannot be undone.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: () =>
            deleteRecord.mutate(record, {
              onSuccess: () => {
                animate();
                setView("category");
                setSelectedRecordId(null);
                showBanner(`Deleted "${record.title}" from your vault`);
              },
              onError: () =>
                showBanner("Could not delete the record. Please try again."),
            }),
        },
      ],
    );
  };

  const totalRecords = cats.reduce((s, c) => s + c.records.length, 0);
  const encryptedCount = cats.reduce(
    (s, c) => s + c.records.filter((r) => r.encrypted).length,
    0,
  );
  const encryptedPct =
    totalRecords > 0 ? Math.round((encryptedCount / totalRecords) * 100) : 100;

  return (
    <ScreenShell>
      {banner ? (
        <ActionBanner message={banner} onDismiss={() => setBanner(null)} />
      ) : null}

      {view === "record" && recordCtx ? (
        <RecordDetailView
          record={recordCtx.record}
          categoryLabel={recordCtx.category.label}
          onBack={goBack}
          onAction={showBanner}
          onDelete={() => confirmDelete(recordCtx.record)}
          deleting={deleteRecord.isPending}
        />
      ) : view === "category" && selectedCategory ? (
        <CategoryDetailView
          category={selectedCategory}
          searchQuery={searchQuery}
          sortMode={sortMode}
          onBack={goBack}
          onRecordPress={openRecord}
          onSort={cycleSort}
          sortLabel={sortLabel}
        />
      ) : (
        <>
          <View className="flex-row items-center justify-between pt-2">
            <TouchableOpacity
              activeOpacity={0.7}
              onPress={() => setMenuOpen((v) => !v)}
              className={`h-10 w-10 items-center justify-center rounded-full ${
                menuOpen ? "bg-accent-light" : "bg-surface"
              }`}
            >
              <Ionicons
                name={menuOpen ? "close" : "menu-outline"}
                size={22}
                color={menuOpen ? colors.accentDeep : colors.textPrimary}
              />
            </TouchableOpacity>
            <Text className="text-lg font-bold text-text-primary">My Health Vault</Text>
            <TouchableOpacity
              activeOpacity={0.7}
              onPress={toggleSearch}
              className={`h-10 w-10 items-center justify-center rounded-full ${
                searchOpen ? "bg-accent-light" : "bg-surface"
              }`}
            >
              <Ionicons
                name={searchOpen ? "close" : "search-outline"}
                size={20}
                color={searchOpen ? colors.accentDeep : colors.textSecondary}
              />
            </TouchableOpacity>
          </View>

          {menuOpen ? (
            <View className="mt-4 gap-2 rounded-2xl border border-hairline bg-surface p-3">
              {MENU_ITEMS.map((item) => (
                <TouchableOpacity
                  key={item.id}
                  activeOpacity={0.7}
                  onPress={() => {
                    if (item.id === "upload") {
                      setMenuOpen(false);
                      router.push("/upload");
                      return;
                    }
                    if (item.id === "consent") {
                      setMenuOpen(false);
                      router.push("/consent");
                      return;
                    }
                    const msgs: Record<string, string> = {
                      sync: "Vault synced — all records up to date",
                      export: "Export started — encrypted archive preparing",
                      help: "Support ticket created — we'll respond within 24h",
                    };
                    showBanner(msgs[item.id] ?? "Action completed");
                  }}
                  className="flex-row items-center gap-3 rounded-xl px-3 py-3 active:bg-surface-muted"
                >
                  <View className="h-9 w-9 items-center justify-center rounded-lg bg-accent-light">
                    <Ionicons name={item.icon} size={18} color={colors.accentDeep} />
                  </View>
                  <Text className="text-sm font-semibold text-text-primary">
                    {item.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          ) : null}

          {searchOpen ? (
            <View className="mt-4 flex-row items-center rounded-2xl border border-hairline bg-surface px-4">
              <Ionicons name="search" size={18} color={colors.textMuted} />
              <TextInput
                value={searchQuery}
                onChangeText={setSearchQuery}
                placeholder="Search records or categories…"
                placeholderTextColor={colors.textMuted}
                className="ml-2 flex-1 py-3 text-sm text-text-primary"
                autoFocus
              />
              {searchQuery.length > 0 ? (
                <TouchableOpacity onPress={() => setSearchQuery("")}>
                  <Ionicons name="close-circle" size={18} color={colors.textMuted} />
                </TouchableOpacity>
              ) : null}
            </View>
          ) : null}

          <Text className="mt-4 text-sm text-text-secondary">
            Browse and manage your encrypted health records.
          </Text>

          <View className="mt-4 flex-row gap-3">
            <View className="flex-1 rounded-2xl border border-hairline bg-surface px-4 py-3">
              <Text className="text-xs text-text-muted">Total Records</Text>
              <Text className="mt-0.5 text-lg font-bold text-text-primary">
                {totalRecords}
              </Text>
            </View>
            <View className="flex-1 rounded-2xl border border-hairline bg-surface px-4 py-3">
              <Text className="text-xs text-text-muted">Categories</Text>
              <Text className="mt-0.5 text-lg font-bold text-text-primary">
                {cats.length}
              </Text>
            </View>
            <View className="flex-1 rounded-2xl border border-hairline bg-surface px-4 py-3">
              <Text className="text-xs text-text-muted">Encrypted</Text>
              <Text className="mt-0.5 text-lg font-bold text-accent">{encryptedPct}%</Text>
            </View>
          </View>

          <View className="mt-4 flex-row gap-3">
            <TouchableOpacity
              activeOpacity={0.85}
              onPress={() => router.push("/upload")}
              className="flex-1 flex-row items-center justify-center gap-2 rounded-2xl bg-accent py-3.5"
            >
              <Ionicons name="cloud-upload-outline" size={18} color="#FFFFFF" />
              <Text className="text-xs font-bold text-white">Upload</Text>
            </TouchableOpacity>
            <TouchableOpacity
              activeOpacity={0.85}
              onPress={() => router.push("/consent")}
              className="flex-1 flex-row items-center justify-center gap-2 rounded-2xl border border-hairline bg-surface py-3.5"
            >
              <Ionicons name="shield-checkmark-outline" size={18} color={colors.accentDeep} />
              <Text className="text-xs font-bold text-accent-deep">Consent</Text>
            </TouchableOpacity>
          </View>

          {seedLoading || isLoading ? (
            <LoadingState label="Decrypting vault…" />
          ) : isError ? (
            <View className="mt-6">
              <ErrorState
                message={getQueryErrorMessage(error)}
                onRetry={() => refetch()}
              />
            </View>
          ) : cats.length === 0 ? (
            <View className="mt-6">
              <EmptyState message="Your vault is empty. Upload a document to begin." />
            </View>
          ) : (
            <View className="mt-6 gap-3">
              {filteredCategories.map((category) => (
                <CategoryRow
                  key={category.id}
                  icon={category.icon}
                  label={category.label}
                  count={category.records.length}
                  onPress={() => openCategory(category.id)}
                />
              ))}
            </View>
          )}
        </>
      )}
    </ScreenShell>
  );
}
