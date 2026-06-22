import { Ionicons } from "@expo/vector-icons";
import { useRef, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from "react-native";

import { colors } from "@/constants/theme";
import { useAuth } from "@/context/AuthContext";
import type { ClinicalSafetyReport, FraudReport } from "@/lib/models";
import {
  CLINICAL_SAFETY_SUGGESTIONS,
  FRAUD_SUGGESTIONS,
  sendAgentChatMessage,
  type AgentChatTurn,
  type AgentChatType,
} from "@/services/agentChat";

type ChatMessage = AgentChatTurn & { id: string };

type AgentReportChatProps = {
  agentType: AgentChatType;
  report: ClinicalSafetyReport | FraudReport;
  accent?: "accent" | "amber";
};

export function AgentReportChat({
  agentType,
  report,
  accent = "accent",
}: AgentReportChatProps) {
  const { user } = useAuth();
  const scrollRef = useRef<ScrollView>(null);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: "intro",
      role: "assistant",
      content:
        agentType === "clinical_safety"
          ? "Scan complete — ask me about any finding, what to do next, or your highest-risk items. I only know what's in this report."
          : "Scan complete — ask about suspicious patterns, doctor shopping, refills, or insurance flags. I only know what's in this report.",
    },
  ]);

  const isAmber = accent === "amber";
  const btnClass = isAmber ? "bg-amber" : "bg-accent";
  const chipBorder = isAmber ? "border-amber" : "border-accent";
  const chipBg = isAmber ? "bg-amber-light" : "bg-accent-light";
  const suggestions =
    agentType === "clinical_safety" ? CLINICAL_SAFETY_SUGGESTIONS : FRAUD_SUGGESTIONS;

  const send = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || sending || !user?.id) return;

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: "user",
      content: trimmed,
    };
    setMessages((prev) => [...prev, userMsg]);
    setInput("");
    setSending(true);

    try {
      const history: AgentChatTurn[] = messages
        .filter((m) => m.id !== "intro")
        .map(({ role, content }) => ({ role, content }));
      const { reply } = await sendAgentChatMessage({
        patientId: user.id,
        agentType,
        message: trimmed,
        history,
        report,
      });
      setMessages((prev) => [
        ...prev,
        { id: `a-${Date.now()}`, role: "assistant", content: reply },
      ]);
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: "assistant",
          content: "Sorry, I couldn't process that. Try again in a moment.",
        },
      ]);
    } finally {
      setSending(false);
      setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 80);
    }
  };

  return (
    <View className="mt-8 rounded-3xl border border-hairline bg-white overflow-hidden">
      <View className={`flex-row items-center gap-2 border-b border-hairline px-4 py-3 ${chipBg}`}>
        <Ionicons
          name="chatbubbles-outline"
          size={18}
          color={isAmber ? colors.amber : colors.accentDeep}
        />
        <View className="flex-1">
          <Text className="text-sm font-bold text-text-primary">Ask the agent</Text>
          <Text className="text-[10px] text-text-muted">
            Follow-up questions about this scan · report context only
          </Text>
        </View>
      </View>

      <ScrollView
        ref={scrollRef}
        className="max-h-56 px-4 py-3"
        onContentSizeChange={() => scrollRef.current?.scrollToEnd({ animated: true })}
      >
        {messages.map((msg) => (
          <View
            key={msg.id}
            className={`mb-2 max-w-[92%] rounded-2xl px-3 py-2.5 ${
              msg.role === "user" ? `ml-auto ${btnClass}` : "mr-auto bg-surface-muted"
            }`}
          >
            <Text
              className={`text-sm leading-5 ${
                msg.role === "user" ? "text-white" : "text-text-primary"
              }`}
            >
              {msg.content}
            </Text>
          </View>
        ))}
        {sending ? (
          <View className="mb-2 mr-auto flex-row items-center gap-2 rounded-2xl bg-surface-muted px-3 py-2">
            <ActivityIndicator size="small" color={colors.textMuted} />
            <Text className="text-xs text-text-muted">Thinking…</Text>
          </View>
        ) : null}
      </ScrollView>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerClassName="gap-2 px-4 pb-2"
      >
        {suggestions.map((s) => (
          <Pressable
            key={s}
            onPress={() => send(s)}
            disabled={sending}
            className={`rounded-full border ${chipBorder} ${chipBg} px-3 py-1.5 active:opacity-80`}
          >
            <Text className="text-xs text-text-secondary">{s}</Text>
          </Pressable>
        ))}
      </ScrollView>

      <View className="flex-row items-center gap-2 border-t border-hairline px-4 py-3">
        <TextInput
          value={input}
          onChangeText={setInput}
          placeholder="Ask about this report…"
          placeholderTextColor={colors.textMuted}
          editable={!sending}
          className="flex-1 rounded-xl bg-surface-muted px-4 py-2.5 text-sm text-text-primary"
          onSubmitEditing={() => void send(input)}
          returnKeyType="send"
        />
        <Pressable
          onPress={() => void send(input)}
          disabled={sending || !input.trim()}
          className={`h-10 w-10 items-center justify-center rounded-xl ${btnClass} active:opacity-90 ${
            sending || !input.trim() ? "opacity-50" : ""
          }`}
        >
          <Ionicons name="send" size={16} color="#FFFFFF" />
        </Pressable>
      </View>
    </View>
  );
}
