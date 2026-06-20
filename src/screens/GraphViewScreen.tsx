import { Ionicons } from "@expo/vector-icons";
import { useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { WebView, type WebViewMessageEvent } from "react-native-webview";

import { colors } from "@/constants/theme";

// ─── 5-Tier network matrix ───────────────────────────────────────────────────

type NodeGroup = "Root" | "Hub" | "SubHub" | "LeafData" | "Alert";
type LayoutMode = "force" | "radial" | "tree";

type GraphNode = {
  id: string;
  group: NodeGroup;
  level: 0 | 1 | 2 | 3;
  isAlert?: boolean;
  fx?: number;
  fy?: number;
};

type GraphLink = {
  source: string;
  target: string;
  /** Dotted inter-link when true; solid tree link when false/omitted. */
  isCrossLink?: boolean;
};

const ROOT_ID = "Riya";

/** Monochromatic blue hierarchy + single red alert accent. */
const GROUP_COLORS: Record<NodeGroup, string> = {
  Root: "#1E3A8A",
  Hub: "#2563EB",
  SubHub: "#38BDF8",
  LeafData: "#BFDBFE",
  Alert: "#EF4444",
};

const GROUP_RADIUS: Record<NodeGroup, number> = {
  Root: 13,
  Hub: 9,
  SubHub: 7,
  LeafData: 6,
  Alert: 6,
};

/** Zoom level at which a node's label becomes visible (bigger tiers reveal earlier). */
const GROUP_MIN_ZOOM: Record<NodeGroup, number> = {
  Root: 0,
  Hub: 0.55,
  SubHub: 1.0,
  LeafData: 1.7,
  Alert: 1.4,
};

const TIER_LABELS: Record<NodeGroup, string> = {
  Root: "Tier 0 · Root (Patient)",
  Hub: "Tier 1 · Hub",
  SubHub: "Tier 2 · Sub-Hub",
  LeafData: "Tier 3 · Data Entity",
  Alert: "Tier 3 · Alert",
};

const NODES: GraphNode[] = [
  { id: ROOT_ID, group: "Root", level: 0, fx: 0, fy: 0 },

  { id: "Medical profile", group: "Hub", level: 1 },
  { id: "Medical history", group: "Hub", level: 1 },
  { id: "Security", group: "Hub", level: 1 },

  { id: "Medications", group: "SubHub", level: 2 },
  { id: "Providers", group: "SubHub", level: 2 },

  { id: "Atorvastatin 20mg", group: "LeafData", level: 3 },
  { id: "City General", group: "LeafData", level: 3 },
  { id: "Dr. Amit Patel", group: "LeafData", level: 3 },
  { id: "Alert Flag #0241", group: "Alert", level: 3, isAlert: true },
];

const LINKS: GraphLink[] = [
  // Solid tree links
  { source: ROOT_ID, target: "Medical profile" },
  { source: ROOT_ID, target: "Medical history" },
  { source: ROOT_ID, target: "Security" },
  { source: "Medical profile", target: "Medications" },
  { source: "Medications", target: "Atorvastatin 20mg" },
  { source: "Medical history", target: "Providers" },
  { source: "Providers", target: "City General" },

  // Dotted inter-links (cross-silo)
  { source: "Atorvastatin 20mg", target: "Dr. Amit Patel", isCrossLink: true },
  { source: "Dr. Amit Patel", target: "City General", isCrossLink: true },
  { source: "Atorvastatin 20mg", target: "Alert Flag #0241", isCrossLink: true },
];

// ─── WebView HTML bundle ─────────────────────────────────────────────────────

function buildGraphHtml(): string {
  const dataJson = JSON.stringify({
    nodes: NODES.map((n) => ({
      ...n,
      color: GROUP_COLORS[n.group],
      radius: GROUP_RADIUS[n.group],
      minZoom: GROUP_MIN_ZOOM[n.group],
    })),
    links: LINKS,
  });

  // Embedded JS avoids template literals / ${} (only ${dataJson} is injected).
  return `<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
    <style>
      html, body { margin: 0; padding: 0; height: 100%; background: #FFFFFF; overflow: hidden; }
      #graph { width: 100vw; height: 100vh; }
    </style>
    <script src="https://unpkg.com/force-graph"></script>
  </head>
  <body>
    <div id="graph"></div>
    <script>
      (function () {
        var DATA = ${dataJson};
        var ROOT_ID = ${JSON.stringify(ROOT_ID)};
        var state = { layout: 'force', spacing: 1 };
        var Graph = null;
        var rootNode = null;

        function post(payload) {
          if (window.ReactNativeWebView) {
            window.ReactNativeWebView.postMessage(JSON.stringify(payload));
          }
        }

        function byLevel() {
          var groups = {};
          DATA.nodes.forEach(function (n) {
            if (n.id === ROOT_ID) return;
            var k = n.level;
            if (!groups[k]) groups[k] = [];
            groups[k].push(n);
          });
          return groups;
        }

        function clearPins() {
          DATA.nodes.forEach(function (n) {
            if (n.id !== ROOT_ID) { n.fx = undefined; n.fy = undefined; }
          });
        }

        function enforceRoot() {
          if (!rootNode) return;
          rootNode.fx = 0; rootNode.fy = 0;
          rootNode.x = 0; rootNode.y = 0;
          rootNode.vx = 0; rootNode.vy = 0;
        }

        function applyLayout() {
          var s = state.spacing;

          if (state.layout === 'force') {
            clearPins();
            Graph.d3Force('charge').strength(-170 * s);
            Graph.d3Force('link')
              .distance(function (link) {
                var lvl = (link.source && link.source.level) || 0;
                return (lvl === 0 ? 85 : 48) * s;
              })
              .strength(0.75);
            Graph.d3ReheatSimulation();
          } else if (state.layout === 'radial') {
            var rings = { 1: 90, 2: 165, 3: 240 };
            var groups = byLevel();
            Object.keys(groups).forEach(function (lvl) {
              var arr = groups[lvl];
              var R = (rings[lvl] || 240) * s;
              for (var i = 0; i < arr.length; i++) {
                var ang = (2 * Math.PI * i) / arr.length - Math.PI / 2;
                arr[i].fx = R * Math.cos(ang);
                arr[i].fy = R * Math.sin(ang);
                arr[i].x = arr[i].fx; arr[i].y = arr[i].fy;
              }
            });
          } else if (state.layout === 'tree') {
            var gapY = 95 * s;
            var gapX = 78 * s;
            var groups2 = byLevel();
            Object.keys(groups2).forEach(function (lvl) {
              var arr = groups2[lvl];
              var y = parseInt(lvl, 10) * gapY;
              var startX = -((arr.length - 1) / 2) * gapX;
              for (var i = 0; i < arr.length; i++) {
                arr[i].fx = startX + i * gapX;
                arr[i].fy = y;
                arr[i].x = arr[i].fx; arr[i].y = arr[i].fy;
              }
            });
          }

          enforceRoot();
          setTimeout(function () { Graph.zoomToFit(450, 45); }, 60);
        }

        window.applyControl = function (str) {
          try {
            var m = JSON.parse(str);
            if (m.type === 'layout') { state.layout = m.value; applyLayout(); }
            else if (m.type === 'spacing') { state.spacing = m.value; applyLayout(); }
            else if (m.type === 'reset') {
              state.layout = 'force'; state.spacing = 1;
              clearPins(); applyLayout();
            } else if (m.type === 'fit') {
              Graph.zoomToFit(450, 45);
            }
          } catch (e) {}
          return true;
        };

        function start() {
          if (!window.ForceGraph) { setTimeout(start, 60); return; }

          var elem = document.getElementById('graph');
          Graph = ForceGraph()(elem)
            .backgroundColor('#FFFFFF')
            .nodeId('id')
            .nodeRelSize(1)
            .nodeLabel(function () { return ''; })
            .linkColor(function (link) {
              return link.isCrossLink ? '#94A3B8' : '#CBD5E1';
            })
            .linkWidth(function (link) {
              return link.isCrossLink ? 1.2 : 1.4;
            })
            .linkLineDash(function (link) {
              return link.isCrossLink ? [3, 3] : null;
            })
            .nodeCanvasObject(function (node, ctx, globalScale) {
              var r = node.radius || 6;

              ctx.beginPath();
              ctx.arc(node.x, node.y, r, 0, 2 * Math.PI, false);
              ctx.fillStyle = node.color;
              ctx.fill();

              if (node.level === 0) {
                ctx.lineWidth = 1.6; ctx.strokeStyle = '#0F172A'; ctx.stroke();
              } else if (node.isAlert) {
                ctx.lineWidth = 1.4; ctx.strokeStyle = '#B91C1C'; ctx.stroke();
              } else if (node.group === 'LeafData') {
                ctx.lineWidth = 0.8; ctx.strokeStyle = '#93C5FD'; ctx.stroke();
              }

              // Zoom-aware labels: big tiers reveal when zoomed out, leaves
              // only reveal once zoomed in close.
              var minZoom = node.minZoom || 0;
              if (globalScale >= minZoom) {
                var fontSize = (node.level === 0 ? 14 : 11) / globalScale;
                ctx.font = '600 ' + fontSize + 'px Sans-Serif';
                ctx.textAlign = 'center';
                ctx.textBaseline = 'top';
                ctx.fillStyle = node.isAlert ? '#B91C1C' : '#0F172A';
                ctx.fillText(node.id, node.x, node.y + r + fontSize * 0.35);
              }
            })
            .nodePointerAreaPaint(function (node, color, ctx) {
              var r = (node.radius || 6) + 3;
              ctx.fillStyle = color;
              ctx.beginPath();
              ctx.arc(node.x, node.y, r, 0, 2 * Math.PI, false);
              ctx.fill();
            })
            .onNodeClick(function (node) {
              post({
                type: 'select', id: node.id, group: node.group,
                level: node.level, isAlert: !!node.isAlert
              });
            })
            .onNodeDrag(function (node) {
              // The root can never be dragged away from the origin.
              if (node.id === ROOT_ID) { node.fx = 0; node.fy = 0; }
            })
            .onBackgroundClick(function () { post({ type: 'deselect' }); });

          Graph.graphData(DATA);

          DATA.nodes.forEach(function (n) { if (n.id === ROOT_ID) rootNode = n; });
          enforceRoot();
          Graph.onEngineTick(enforceRoot);

          Graph.d3VelocityDecay(0.4);
          Graph.d3AlphaDecay(0.018);
          Graph.cooldownTime(6000);

          function resize() { Graph.width(window.innerWidth).height(window.innerHeight); }
          window.addEventListener('resize', resize);
          resize();

          applyLayout();
          post({ type: 'ready' });
        }

        start();
      })();
    </script>
  </body>
</html>`;
}

// ─── Native overlays ─────────────────────────────────────────────────────────

function Legend() {
  const items: { label: string; color: string }[] = [
    { label: "Root", color: GROUP_COLORS.Root },
    { label: "Hub", color: GROUP_COLORS.Hub },
    { label: "Sub-Hub", color: GROUP_COLORS.SubHub },
    { label: "Data", color: GROUP_COLORS.LeafData },
    { label: "Alert", color: GROUP_COLORS.Alert },
  ];

  return (
    <View className="flex-1 flex-row flex-wrap gap-x-4 gap-y-2 rounded-2xl border border-hairline bg-surface px-4 py-3">
      {items.map((item) => (
        <View key={item.label} className="flex-row items-center gap-1.5">
          <View
            className="h-2.5 w-2.5 rounded-full"
            style={{ backgroundColor: item.color }}
          />
          <Text className="text-xs font-medium text-text-secondary">
            {item.label}
          </Text>
        </View>
      ))}
    </View>
  );
}

const LAYOUT_OPTIONS: { value: LayoutMode; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { value: "force", label: "Force", icon: "git-network-outline" },
  { value: "radial", label: "Radial", icon: "radio-outline" },
  { value: "tree", label: "Tree", icon: "git-branch-outline" },
];

function ControlsPanel({
  layout,
  spacing,
  onLayout,
  onSpacing,
  onReset,
  onFit,
}: {
  layout: LayoutMode;
  spacing: number;
  onLayout: (l: LayoutMode) => void;
  onSpacing: (s: number) => void;
  onReset: () => void;
  onFit: () => void;
}) {
  return (
    <View className="mt-3 rounded-2xl border border-hairline bg-surface p-4">
      {/* Layout segmented control */}
      <Text className="text-xs font-semibold uppercase tracking-wider text-text-muted">
        Layout
      </Text>
      <View className="mt-2 flex-row gap-2">
        {LAYOUT_OPTIONS.map((opt) => {
          const active = layout === opt.value;
          return (
            <TouchableOpacity
              key={opt.value}
              activeOpacity={0.8}
              onPress={() => onLayout(opt.value)}
              className={`flex-1 flex-row items-center justify-center gap-1.5 rounded-xl border py-2.5 ${
                active
                  ? "border-accent bg-accent-light"
                  : "border-hairline bg-surface-muted"
              }`}
            >
              <Ionicons
                name={opt.icon}
                size={15}
                color={active ? colors.accentDeep : colors.textMuted}
              />
              <Text
                className={`text-xs font-semibold ${
                  active ? "text-accent-deep" : "text-text-muted"
                }`}
              >
                {opt.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {/* Spacing stepper */}
      <View className="mt-4 flex-row items-center justify-between">
        <Text className="text-xs font-semibold uppercase tracking-wider text-text-muted">
          Spacing
        </Text>
        <View className="flex-row items-center gap-3">
          <TouchableOpacity
            activeOpacity={0.7}
            onPress={() => onSpacing(Math.max(0.7, +(spacing - 0.15).toFixed(2)))}
            className="h-8 w-8 items-center justify-center rounded-lg border border-hairline bg-surface-muted"
          >
            <Ionicons name="remove" size={16} color={colors.textSecondary} />
          </TouchableOpacity>
          <Text className="w-10 text-center text-sm font-bold text-text-primary">
            {Math.round(spacing * 100)}%
          </Text>
          <TouchableOpacity
            activeOpacity={0.7}
            onPress={() => onSpacing(Math.min(1.75, +(spacing + 0.15).toFixed(2)))}
            className="h-8 w-8 items-center justify-center rounded-lg border border-hairline bg-surface-muted"
          >
            <Ionicons name="add" size={16} color={colors.textSecondary} />
          </TouchableOpacity>
        </View>
      </View>

      {/* Actions */}
      <View className="mt-4 flex-row gap-2">
        <TouchableOpacity
          activeOpacity={0.8}
          onPress={onFit}
          className="flex-1 flex-row items-center justify-center gap-1.5 rounded-xl border border-hairline bg-surface-muted py-2.5"
        >
          <Ionicons name="scan-outline" size={15} color={colors.textSecondary} />
          <Text className="text-xs font-semibold text-text-secondary">Fit</Text>
        </TouchableOpacity>
        <TouchableOpacity
          activeOpacity={0.8}
          onPress={onReset}
          className="flex-1 flex-row items-center justify-center gap-1.5 rounded-xl bg-accent py-2.5"
        >
          <Ionicons name="refresh" size={15} color="#FFFFFF" />
          <Text className="text-xs font-bold text-white">Reset</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

type SelectedNode = {
  id: string;
  group: NodeGroup;
  level: number;
  isAlert: boolean;
};

function NodeInfoSheet({
  node,
  connections,
  onClose,
}: {
  node: SelectedNode;
  connections: string[];
  onClose: () => void;
}) {
  const isAlert = node.isAlert;
  const accentText = isAlert ? "text-red-500" : "text-accent";
  const chipBg = isAlert ? "bg-red-50" : "bg-accent-light";
  const chipText = isAlert ? "text-red-500" : "text-accent-deep";

  return (
    <View
      className="absolute inset-x-3 bottom-3 rounded-3xl border border-hairline bg-surface p-5"
      style={{
        shadowColor: "#0F172A",
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.12,
        shadowRadius: 16,
        elevation: 8,
      }}
    >
      <View className="flex-row items-start justify-between">
        <View className="flex-1 pr-3">
          <View className="flex-row items-center gap-2">
            <View
              className="h-3 w-3 rounded-full"
              style={{ backgroundColor: GROUP_COLORS[node.group] }}
            />
            <Text
              className={`text-xs font-semibold uppercase tracking-wider ${accentText}`}
            >
              {TIER_LABELS[node.group]}
            </Text>
          </View>
          <Text className="mt-2 text-xl font-bold text-text-primary">
            {node.id}
          </Text>
        </View>

        <TouchableOpacity
          activeOpacity={0.7}
          onPress={onClose}
          className="h-9 w-9 items-center justify-center rounded-full bg-surface-muted"
        >
          <Ionicons name="close" size={18} color={colors.textSecondary} />
        </TouchableOpacity>
      </View>

      <View className="mt-4 flex-row gap-3">
        <View className="flex-1 rounded-2xl bg-surface-muted px-3 py-2.5">
          <Text className="text-xs text-text-muted">Tier Level</Text>
          <Text className="mt-0.5 text-base font-bold text-text-primary">
            L{node.level}
          </Text>
        </View>
        <View className="flex-1 rounded-2xl bg-surface-muted px-3 py-2.5">
          <Text className="text-xs text-text-muted">Links</Text>
          <Text className="mt-0.5 text-base font-bold text-text-primary">
            {connections.length}
          </Text>
        </View>
        <View className="flex-1 rounded-2xl bg-surface-muted px-3 py-2.5">
          <Text className="text-xs text-text-muted">Status</Text>
          <Text
            className={`mt-0.5 text-base font-bold ${
              isAlert ? "text-red-500" : "text-accent"
            }`}
          >
            {isAlert ? "Risk" : "OK"}
          </Text>
        </View>
      </View>

      <View className="my-4 h-px bg-hairline" />

      <Text className="text-xs font-semibold uppercase tracking-wider text-text-muted">
        Connected Nodes ({connections.length})
      </Text>

      {connections.length > 0 ? (
        <View className="mt-2.5 flex-row flex-wrap gap-2">
          {connections.map((name) => (
            <View key={name} className={`rounded-full px-3 py-1.5 ${chipBg}`}>
              <Text className={`text-sm font-medium ${chipText}`}>{name}</Text>
            </View>
          ))}
        </View>
      ) : (
        <Text className="mt-2 text-sm text-text-muted">
          No direct connections.
        </Text>
      )}
    </View>
  );
}

// ─── Screen ──────────────────────────────────────────────────────────────────

export default function GraphViewScreen() {
  const webRef = useRef<WebView>(null);
  const [selectedNode, setSelectedNode] = useState<SelectedNode | null>(null);
  const [ready, setReady] = useState(false);
  const [showControls, setShowControls] = useState(false);
  const [layout, setLayout] = useState<LayoutMode>("force");
  const [spacing, setSpacing] = useState(1);

  const html = useMemo(() => buildGraphHtml(), []);

  const connections = useMemo(() => {
    if (!selectedNode) return [];
    const names = new Set<string>();
    LINKS.forEach((link) => {
      if (link.source === selectedNode.id) names.add(link.target);
      if (link.target === selectedNode.id) names.add(link.source);
    });
    return Array.from(names);
  }, [selectedNode]);

  const sendControl = (payload: Record<string, unknown>) => {
    const json = JSON.stringify(payload);
    webRef.current?.injectJavaScript(
      `if(window.applyControl){window.applyControl(${JSON.stringify(json)});} true;`,
    );
  };

  const handleLayout = (value: LayoutMode) => {
    setLayout(value);
    sendControl({ type: "layout", value });
  };

  const handleSpacing = (value: number) => {
    setSpacing(value);
    sendControl({ type: "spacing", value });
  };

  const handleReset = () => {
    setLayout("force");
    setSpacing(1);
    sendControl({ type: "reset" });
  };

  const handleMessage = (event: WebViewMessageEvent) => {
    try {
      const payload = JSON.parse(event.nativeEvent.data);
      if (payload.type === "ready") {
        setReady(true);
      } else if (payload.type === "select") {
        setSelectedNode({
          id: payload.id,
          group: payload.group,
          level: payload.level,
          isAlert: !!payload.isAlert,
        });
      } else if (payload.type === "deselect") {
        setSelectedNode(null);
      }
    } catch {
      // Ignore malformed messages.
    }
  };

  return (
    <SafeAreaView className="flex-1 bg-canvas" edges={["left", "right"]}>
      <View className="px-5 pb-3 pt-1">
        <Text className="text-2xl font-bold text-text-primary">Health Brain</Text>
        <Text className="mt-1 text-sm text-text-secondary">
          Riya&apos;s 5-tier knowledge graph. Tap any node to inspect it.
        </Text>

        <View className="mt-4 flex-row items-stretch gap-2">
          <Legend />
          <TouchableOpacity
            activeOpacity={0.8}
            onPress={() => setShowControls((v) => !v)}
            className={`items-center justify-center rounded-2xl border px-3 ${
              showControls
                ? "border-accent bg-accent-light"
                : "border-hairline bg-surface"
            }`}
          >
            <Ionicons
              name="options-outline"
              size={20}
              color={showControls ? colors.accentDeep : colors.textSecondary}
            />
          </TouchableOpacity>
        </View>

        {showControls ? (
          <ControlsPanel
            layout={layout}
            spacing={spacing}
            onLayout={handleLayout}
            onSpacing={handleSpacing}
            onReset={handleReset}
            onFit={() => sendControl({ type: "fit" })}
          />
        ) : null}
      </View>

      <View className="mx-3 flex-1 overflow-hidden rounded-3xl border border-hairline bg-surface">
        <WebView
          ref={webRef}
          originWhitelist={["*"]}
          source={{ html }}
          onMessage={handleMessage}
          javaScriptEnabled
          domStorageEnabled
          scrollEnabled={false}
          bounces={false}
          androidLayerType="hardware"
          style={{ backgroundColor: "#FFFFFF" }}
        />

        {!ready ? (
          <View className="absolute inset-0 items-center justify-center bg-surface">
            <ActivityIndicator size="large" color={colors.accent} />
            <Text className="mt-3 text-sm text-text-muted">
              Building knowledge graph…
            </Text>
          </View>
        ) : null}
      </View>

      {selectedNode ? (
        <NodeInfoSheet
          node={selectedNode}
          connections={connections}
          onClose={() => setSelectedNode(null)}
        />
      ) : null}
    </SafeAreaView>
  );
}
