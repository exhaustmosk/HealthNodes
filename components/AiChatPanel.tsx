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
import {
  useAppointments,
  useDoctors,
  useProfile,
  useVaultCategories,
} from "@/hooks/useHealthData";
import type { Appointment, Doctor, VaultCategory } from "@/lib/models";

type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  text: string;
};

type AiContext = {
  categories: VaultCategory[];
  appointments: Appointment[];
  doctors: Doctor[];
};

function buildWelcome(name: string): ChatMessage {
  return {
    id: "welcome",
    role: "assistant",
    text: `Hi ${name}! I'm your HealthNode AI assistant. I can help with appointments, medications, and vault questions — all answered from your live vault.`,
  };
}

/** Generates a reply grounded entirely in the user's live backend data. */
function getAiReply(input: string, ctx: AiContext): string {
  const q = input.toLowerCase();
  const upcoming = ctx.appointments.filter((a) => a.status === "upcoming");
  const meds = ctx.categories.find((c) => c.slug === "rx")?.records ?? [];
  const activeMeds = meds.filter((m) => m.status !== "expired");
  const labs = ctx.categories.find((c) => c.slug === "lab")?.records ?? [];

  if (q.includes("appointment") || q.includes("next") || q.includes("visit")) {
    if (upcoming.length === 0)
      return "You have no upcoming appointments. Open Doctor Connect to book one.";
    const a = upcoming[0];
    return `Your next appointment is with ${a.doctorName} (${a.specialty}) on ${a.date} at ${a.time}${
      a.hospital ? ` at ${a.hospital}` : ""
    }.`;
  }
  if (q.includes("medication") || q.includes("medicine") || q.includes("drug")) {
    if (activeMeds.length === 0)
      return "I don't see any active medications in your vault right now.";
    const list = activeMeds
      .map((m) => `${m.title}${m.subtitle ? ` (${m.subtitle})` : ""}`)
      .join(", ");
    return `You have ${activeMeds.length} active medication${
      activeMeds.length === 1 ? "" : "s"
    }: ${list}. All are E2EE-sealed in your vault.`;
  }
  if (q.includes("chest") || q.includes("cardio") || q.includes("heart")) {
    const cardio = ctx.doctors.find((d) => /cardio/i.test(d.specialty));
    if (cardio)
      return `For cardiac concerns, contact ${cardio.name} (${cardio.specialty})${
        cardio.hospital ? ` at ${cardio.hospital}` : ""
      }. Next slot: ${cardio.nextSlot}. For emergencies, call emergency services immediately.`;
    return "For chest pain, please contact your physician or emergency services immediately.";
  }
  if (q.includes("lab") || q.includes("result") || q.includes("hba1c")) {
    if (labs.length === 0) return "No lab reports found in your vault yet.";
    const recent = labs
      .slice(0, 4)
      .map((l) => `${l.title} (${l.subtitle})`)
      .join("; ");
    return `Your latest lab results — ${recent}. Full reports live in your Vault under Lab Reports.`;
  }
  if (q.includes("doctor") || q.includes("contact") || q.includes("team")) {
    if (ctx.doctors.length === 0)
      return "You don't have any doctors in your network yet.";
    const team = ctx.doctors.map((d) => `${d.name} (${d.specialty})`).join(", ");
    return `Your care team: ${team}. Tap Doctor Connect to book or message any of them.`;
  }
  if (q.includes("hello") || q.includes("hi"))
    return "Hello! How can I help you with your health vault today?";
  return "I can summarize your medications, lab results, upcoming appointments, or care team — just ask.";
}

type AiChatPanelProps = {
  onClose: () => void;
  embedded?: boolean;
};

export function AiChatPanel({ onClose, embedded = false }: AiChatPanelProps) {
  const { data: profile } = useProfile();
  const { data: categories } = useVaultCategories();
  const { data: appointments } = useAppointments();
  const { data: doctors } = useDoctors();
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
      text: getAiReply(text, {
        categories: categories ?? [],
        appointments: appointments ?? [],
        doctors: doctors ?? [],
      }),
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
