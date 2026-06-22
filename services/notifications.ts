import AsyncStorage from "@react-native-async-storage/async-storage";
import type { Ionicons } from "@expo/vector-icons";

import { fetchActivity } from "@/services/activity";
import { fetchSecurityLogs } from "@/services/consent";
import { fetchPendingRequests } from "@/services/requests";

const LAST_READ_KEY = "healthnode_notifications_last_read";

type IoniconName = keyof typeof Ionicons.glyphMap;

export type NotificationCategory =
  | "access_request"
  | "security"
  | "activity"
  | "agent";

export type AppNotification = {
  id: string;
  title: string;
  body: string;
  time: string;
  createdAt: string;
  icon: IoniconName;
  category: NotificationCategory;
  /** Expo Router path */
  href?: string;
  urgent?: boolean;
};

function inferAgentHref(message: string): string | undefined {
  const lower = message.toLowerCase();
  if (lower.includes("fraud") || lower.includes("pattern daemon")) return "/fraud";
  if (lower.includes("clinical safety") || lower.includes("medication safety")) return "/safety";
  if (lower.includes("consent") || lower.includes("authorization")) return "/consent";
  return undefined;
}

function inferActivityHref(title: string, subtitle: string): string | undefined {
  const blob = `${title} ${subtitle}`.toLowerCase();
  if (blob.includes("fraud")) return "/fraud";
  if (blob.includes("clinical safety") || blob.includes("safety agent")) return "/safety";
  if (blob.includes("vault") || blob.includes("record")) return "/(tabs)/vault";
  if (blob.includes("consent") || blob.includes("authorization")) return "/consent";
  if (blob.includes("access request")) return "/(tabs)/requests";
  return undefined;
}

/** Merge pending requests, security audit trail, and activity into one feed. */
export async function fetchNotifications(): Promise<AppNotification[]> {
  const [requests, security, activity] = await Promise.all([
    fetchPendingRequests().catch(() => []),
    fetchSecurityLogs().catch(() => []),
    fetchActivity().catch(() => []),
  ]);

  const items: AppNotification[] = [];

  for (const req of requests) {
    items.push({
      id: `req-${req.id}`,
      title: "Access request pending",
      body: `${req.entity} · ${req.department} — ${req.purpose}`,
      time: req.requestedAt,
      createdAt: req.requestedAtIso,
      icon: "key-outline",
      category: "access_request",
      href: "/(tabs)/requests",
      urgent: true,
    });
  }

  for (const log of security) {
    const urgent =
      /high-priority|critical|anomaly|blocked|failed|fraud/i.test(log.message);
    items.push({
      id: `sec-${log.id}`,
      title: urgent ? "Security alert" : "Security update",
      body: log.message,
      time: log.time,
      createdAt: log.createdAt,
      icon: log.icon,
      category: /fraud|clinical safety|agent|scan/i.test(log.message) ? "agent" : "security",
      href: inferAgentHref(log.message) ?? "/consent",
      urgent,
    });
  }

  for (const act of activity) {
    items.push({
      id: `act-${act.id}`,
      title: act.title,
      body: act.subtitle,
      time: act.time,
      createdAt: act.createdAt,
      icon:
        act.type === "scan"
          ? "scan-outline"
          : act.type === "access"
            ? "key-outline"
            : "pulse-outline",
      category: act.type === "scan" ? "agent" : "activity",
      href: inferActivityHref(act.title, act.subtitle),
    });
  }

  items.sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  );

  return items;
}

export async function getNotificationsLastReadAt(): Promise<string | null> {
  return AsyncStorage.getItem(LAST_READ_KEY);
}

export async function markNotificationsRead(): Promise<void> {
  await AsyncStorage.setItem(LAST_READ_KEY, new Date().toISOString());
}

export async function countUnreadNotifications(): Promise<number> {
  const [items, lastRead] = await Promise.all([
    fetchNotifications(),
    getNotificationsLastReadAt(),
  ]);
  if (!lastRead) {
    return items.filter((i) => i.urgent || i.category === "access_request").length;
  }
  const since = new Date(lastRead).getTime();
  return items.filter((i) => new Date(i.createdAt).getTime() > since).length;
}
