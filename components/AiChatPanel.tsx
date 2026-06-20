import { Ionicons } from "@expo/vector-icons";
import { useRef, useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";

import { colors } from "@/constants/theme";
import { AI_SUGGESTIONS } from "@/constants/doctorData";
import { useProfile } from "@/hooks/useHealthData";

type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  text: string;
};

function buildWelcome(name: string): ChatMessage {
  return {
    id: "welcome",
    role: "assistant",
    text: `Hi ${name}! I'm your HealthNode AI assistant. I can help with appointments, medications, and vault questions — all processed privately on your device.`,
  };
}

function getAiReply(input: string): string {
  const q = input.toLowerCase();
  if (q.includes("appointment") || q.includes("next"))
    return "Your next appointment is with Dr. Amit Patel (Cardiology) on Jun 25, 2026 at 10:30 AM at City General Hospital. Would you like me to send a reminder?";
  if (q.includes("medication") || q.includes("medicine") || q.includes("drug"))
    return "You have 3 active medications: Atorvastatin 20mg (nightly), Metformin 500mg (twice daily), and Amlodipine 5mg (morning). All are verified and E2EE-sealed in your vault.";
  if (q.includes("chest") || q.includes("cardio") || q.includes("heart"))
    return "For chest pain or cardiac concerns, I recommend contacting Dr. Amit Patel (Cardiology) at City General. His next available slot is Jun 25 at 10:30 AM. For emergencies, please call emergency services immediately.";
  if (q.includes("lab") || q.includes("result") || q.includes("hba1c"))
    return "Your latest lab panel (Jun 08): LDL 98, HbA1c 6.4%, CBC normal, LFT normal. Lipid profile is within target on current statin therapy. Full reports are in your Vault under Lab Reports.";
  if (q.includes("doctor") || q.includes("contact"))
    return "Your care team: Dr. Amit Patel (Cardiology), Dr. Priya Sharma (Endocrinology), Dr. Abhishek Ranjan (Internal Medicine), Dr. Kavitha Menon (General Medicine). Tap Doctor Connect to book or message any of them.";
  if (q.includes("hello") || q.includes("hi"))
    return "Hello! How can I help you with your health vault today?";
  return "I've noted your question. Based on your vault data, everything looks stable. For specific medical advice, please consult your doctor. I can help you book an appointment or review your records.";
}

type AiChatPanelProps = {
  onClose: () => void;
  embedded?: boolean;
};

export function AiChatPanel({ onClose, embedded = false }: AiChatPanelProps) {
  const { data: profile } = useProfile();
  const firstName = profile?.fullName?.split(" ")[0] ?? "there";
  const [messages, setMessages] = useState<ChatMessage[]>([
    buildWelcome(firstName),
  ]);
  const [input, setInput] = useState("");
  const scrollRef = useRef<ScrollView>(null);

  const send = (text: string) => {
    if (!text.trim()) return;
    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: "user",
      text: text.trim(),
    };
    const reply: ChatMessage = {
      id: `a-${Date.now()}`,
      role: "assistant",
      text: getAiReply(text),
    };
    setMessages((prev) => [...prev, userMsg, reply]);
    setInput("");
    setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 100);
  };

  const content = (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      className={embedded ? "flex-1" : "flex-1 justify-end"}
    >
      <View
        className={
          embedded
            ? "flex-1 rounded-3xl border border-hairline bg-surface"
            : "mx-3 mb-3 max-h-[75%] rounded-3xl border border-hairline bg-surface"
        }
        style={
          embedded
            ? undefined
            : {
                shadowColor: "#0F172A",
                shadowOffset: { width: 0, height: -4 },
                shadowOpacity: 0.12,
                shadowRadius: 16,
                elevation: 12,
              }
        }
      >
        <View className="flex-row items-center justify-between border-b border-hairline px-4 py-3">
          <View className="flex-row items-center gap-2">
            <View className="h-8 w-8 items-center justify-center rounded-full bg-accent-light">
              <Ionicons name="sparkles" size={16} color={colors.accentDeep} />
            </View>
            <View>
              <Text className="text-sm font-bold text-text-primary">AI Copilot</Text>
              <Text className="text-[10px] text-text-muted">Private · On-device</Text>
            </View>
          </View>
          <TouchableOpacity
            onPress={onClose}
            className="h-8 w-8 items-center justify-center rounded-full bg-surface-muted"
          >
            <Ionicons name="close" size={16} color={colors.textSecondary} />
          </TouchableOpacity>
        </View>

        <ScrollView
          ref={scrollRef}
          className="flex-1 px-4 py-3"
          contentContainerStyle={{ paddingBottom: 8 }}
          onContentSizeChange={() => scrollRef.current?.scrollToEnd({ animated: true })}
        >
          {messages.map((msg) => (
            <View
              key={msg.id}
              className={`mb-3 max-w-[88%] rounded-2xl px-4 py-3 ${
                msg.role === "user"
                  ? "ml-auto bg-accent"
                  : "mr-auto bg-surface-muted"
              }`}
            >
              <Text
                className={`text-sm leading-5 ${
                  msg.role === "user" ? "text-white" : "text-text-primary"
                }`}
              >
                {msg.text}
              </Text>
            </View>
          ))}
        </ScrollView>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerClassName="gap-2 px-4 pb-2"
        >
          {AI_SUGGESTIONS.map((s) => (
            <TouchableOpacity
              key={s}
              activeOpacity={0.8}
              onPress={() => send(s)}
              className="rounded-full border border-hairline bg-surface-muted px-3 py-1.5"
            >
              <Text className="text-xs text-text-secondary">{s}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>

        <View className="flex-row items-center gap-2 border-t border-hairline px-4 py-3">
          <TextInput
            value={input}
            onChangeText={setInput}
            placeholder="Ask about your health…"
            placeholderTextColor={colors.textMuted}
            className="flex-1 rounded-xl bg-surface-muted px-4 py-2.5 text-sm text-text-primary"
            onSubmitEditing={() => send(input)}
            returnKeyType="send"
          />
          <TouchableOpacity
            activeOpacity={0.85}
            onPress={() => send(input)}
            className="h-10 w-10 items-center justify-center rounded-xl bg-accent"
          >
            <Ionicons name="send" size={18} color="#FFFFFF" />
          </TouchableOpacity>
        </View>
      </View>
    </KeyboardAvoidingView>
  );

  if (embedded) return content;

  return (
    <View className="absolute inset-0 justify-end bg-black/30">
      {content}
    </View>
  );
}
