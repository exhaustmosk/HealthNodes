import { Ionicons } from "@expo/vector-icons";
import { useEffect, useRef, useState } from "react";
import {
  Animated,
  ScrollView,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { colors } from "@/constants/theme";
import { useAddGraphLeaf } from "@/hooks/useHealthData";

type UploadVaultScreenProps = {
  onBack?: () => void;
};

const EXTRACTED_NODES = [
  { id: "n1", label: "Lisinopril 10mg", type: "Medication" },
  { id: "n2", label: "Dr. Sarah Jenkins", type: "Provider" },
] as const;

export default function UploadVaultScreen({ onBack }: UploadVaultScreenProps) {
  const [isUploading, setIsUploading] = useState(false);
  const [isComplete, setIsComplete] = useState(false);
  const [statusText, setStatusText] = useState("");
  const progress = useRef(new Animated.Value(0)).current;
  const addLeaf = useAddGraphLeaf();

  const startUpload = () => {
    setIsUploading(true);
    setIsComplete(false);
    setStatusText("AI Pipeline parsing medical entities into graph nodes...");
    progress.setValue(0);

    Animated.timing(progress, {
      toValue: 1,
      duration: 1500,
      useNativeDriver: false,
    }).start(({ finished }) => {
      if (finished) {
        setIsUploading(false);
        setIsComplete(true);
        setStatusText("");
        // Persist the extracted entities into the Health Brain graph.
        EXTRACTED_NODES.forEach((node) =>
          addLeaf.mutate({ label: node.label, nodeType: node.type }),
        );
      }
    });
  };

  useEffect(() => {
    return () => progress.stopAnimation();
  }, [progress]);

  const widthInterp = progress.interpolate({
    inputRange: [0, 1],
    outputRange: ["0%", "100%"],
  });

  return (
    <SafeAreaView className="flex-1 bg-white" edges={["top", "left", "right"]}>
      <ScrollView
        contentContainerClassName="px-6 pb-10 pt-4"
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
          Digital Health Vault
        </Text>
        <Text className="mt-1 text-sm text-text-muted">
          Upload files to expand your Health Brain network
        </Text>

        {/* Dropzone — hidden while uploading or after complete */}
        {!isUploading && !isComplete ? (
          <TouchableOpacity
            activeOpacity={0.85}
            onPress={startUpload}
            className="mt-8 items-center justify-center rounded-3xl border-2 border-dashed border-accent/40 bg-accent-light/50 px-6 py-16"
          >
            <View className="h-16 w-16 items-center justify-center rounded-full bg-accent-light">
              <Ionicons name="cloud-upload-outline" size={36} color={colors.accent} />
            </View>
            <Text className="mt-5 text-center text-base font-semibold text-text-primary">
              Tap to import Prescription, Lab Report, or Medical Scan
            </Text>
            <Text className="mt-2 text-center text-sm text-text-muted">
              PDF / IMG supported
            </Text>
          </TouchableOpacity>
        ) : null}

        {/* Upload progress */}
        {isUploading ? (
          <View className="mt-8 rounded-3xl border border-gray-200 bg-white p-6">
            <View className="flex-row items-center gap-3">
              <Ionicons name="sparkles" size={22} color={colors.accent} />
              <Text className="flex-1 text-sm font-medium text-text-secondary">
                {statusText}
              </Text>
            </View>

            <View className="mt-5 h-3 overflow-hidden rounded-full bg-gray-200">
              <Animated.View
                className="h-full rounded-full bg-accent"
                style={{ width: widthInterp }}
              />
            </View>

            <Text className="mt-3 text-center text-xs text-text-muted">
              Extracting entities · Building graph nodes…
            </Text>
          </View>
        ) : null}

        {/* Success card with extracted nodes */}
        {isComplete ? (
          <View className="mt-8">
            <View className="rounded-3xl border border-accent/25 bg-accent-light/40 p-6">
              <View className="flex-row items-center gap-2">
                <Ionicons name="checkmark-circle" size={24} color={colors.accentDeep} />
                <Text className="text-lg font-bold text-accent-deep">
                  Upload Complete
                </Text>
              </View>
              <Text className="mt-2 text-sm text-text-secondary">
                Document parsed and merged into your Health Brain network.
              </Text>

              <View className="mt-5 gap-3">
                {EXTRACTED_NODES.map((node) => (
                  <View
                    key={node.id}
                    className="flex-row items-center gap-3 rounded-2xl border border-gray-200 bg-white px-4 py-3"
                  >
                    <View className="h-9 w-9 items-center justify-center rounded-xl bg-accent-light">
                      <Ionicons
                        name={
                          node.type === "Medication"
                            ? "medical-outline"
                            : "person-outline"
                        }
                        size={18}
                        color={colors.accentDeep}
                      />
                    </View>
                    <View className="flex-1">
                      <Text className="text-sm font-bold text-accent">
                        + Node Created
                      </Text>
                      <Text className="text-sm text-text-primary">
                        {node.label}{" "}
                        <Text className="text-text-muted">({node.type})</Text>
                      </Text>
                    </View>
                  </View>
                ))}
              </View>
            </View>

            <TouchableOpacity
              activeOpacity={0.85}
              onPress={() => {
                setIsComplete(false);
                progress.setValue(0);
              }}
              className="mt-5 items-center rounded-2xl border border-gray-200 bg-white py-4"
            >
              <Text className="text-sm font-semibold text-text-secondary">
                Upload Another Document
              </Text>
            </TouchableOpacity>
          </View>
        ) : null}

        {/* Info footer */}
        {!isUploading && !isComplete ? (
          <View className="mt-8 rounded-2xl border border-gray-200 bg-gray-50 p-4">
            <Text className="text-xs leading-5 text-text-muted">
              Files are encrypted locally before parsing. The AI pipeline extracts
              medications, providers, and diagnoses as graph nodes — never sent to
              third-party servers.
            </Text>
          </View>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}
