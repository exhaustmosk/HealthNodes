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

import { ErrorState } from "@/components/QueryStates";
import { colors } from "@/constants/theme";
import { useBrainGraph } from "@/hooks/useHealthData";
import type { GraphPayload, NodeGroup } from "@/lib/database.types";

// ─── Network matrix (infinite depth) ─────────────────────────────────────────

type LayoutMode = "force" | "radial" | "tree";

/** Legend swatches — depth-gradient blues + red alert accent. */
const GROUP_COLORS: Record<NodeGroup, string> = {
  Root: "#1E3A8A",
  Hub: "#2563EB",
  SubHub: "#38BDF8",
  LeafData: "#BFDBFE",
  Alert: "#EF4444",
};

const TIER_LABELS: Record<NodeGroup, string> = {
  Root: "Root · Patient core",
  Hub: "Hub · Branch system",
  SubHub: "Sub-Hub · Cluster",
  LeafData: "Data entity",
  Alert: "Alert · Risk flag",
};

// ─── WebView HTML bundle ─────────────────────────────────────────────────────

function buildGraphHtml(payload: GraphPayload): string {
  // Inject ONLY raw graph data — all depth/styling/physics is computed live in
  // the WebView so the engine has no hardcoded tier ceiling.
  const dataJson = JSON.stringify({
    nodes: payload.nodes.map((n) => ({
      id: n.id,
      label: n.label,
      group: n.group,
      level: n.level,
      isAlert: n.isAlert,
      parentId: n.parentId,
      nodeType: n.nodeType,
    })),
    links: payload.links.map((l) => ({
      source: l.source,
      target: l.target,
      isCrossLink: l.isCrossLink,
    })),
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
    <script src="https://cdn.jsdelivr.net/npm/d3@7/dist/d3.min.js"></script>
    <script src="https://unpkg.com/force-graph"></script>
  </head>
  <body>
    <div id="graph"></div>
    <script>
      function rnPost(p) {
        if (window.ReactNativeWebView) { window.ReactNativeWebView.postMessage(JSON.stringify(p)); }
      }
      window.onerror = function (msg, src, line, col) {
        rnPost({ type: 'log', msg: 'JS error: ' + msg + ' @' + line + ':' + col });
        return false;
      };
      (function () {
        var DATA = ${dataJson};
        var d3lib = (window.d3 && window.d3.forceCollide) ? window.d3 : null;
        var Graph = null;
        var rootNode = null;
        var ROOT_ID = null;
        var state = { layout: 'force', spacing: 1, focus: null, hl: null };

        // ── Topology indexes ────────────────────────────────────────────────
        var nodeById = {};
        var childrenByParent = {};
        var neighbors = {};
        DATA.nodes.forEach(function (n) { nodeById[n.id] = n; });
        DATA.nodes.forEach(function (n) {
          if (n.group === 'Root') ROOT_ID = n.id;
          if (n.parentId != null && nodeById[n.parentId]) {
            (childrenByParent[n.parentId] = childrenByParent[n.parentId] || []).push(n);
          }
        });
        if (ROOT_ID === null && DATA.nodes.length) ROOT_ID = DATA.nodes[0].id;

        function lid(x) { return (x && x.id != null) ? x.id : x; }
        DATA.links.forEach(function (l) {
          var s = lid(l.source), t = lid(l.target);
          (neighbors[s] = neighbors[s] || {})[t] = true;
          (neighbors[t] = neighbors[t] || {})[s] = true;
        });

        // ── Dynamic BFS depth (no tier ceiling) ─────────────────────────────
        var maxDepth = 0;
        (function computeDepth() {
          DATA.nodes.forEach(function (n) { n._depth = null; n._reached = false; });
          var root = nodeById[ROOT_ID];
          if (root) {
            root._depth = 0; root._reached = true;
            var q = [root];
            while (q.length) {
              var cur = q.shift();
              var kids = childrenByParent[cur.id] || [];
              for (var i = 0; i < kids.length; i++) {
                var k = kids[i];
                if (k._depth === null) { k._depth = cur._depth + 1; k._reached = true; q.push(k); }
              }
            }
          }
          DATA.nodes.forEach(function (n) {
            if (n._depth === null) n._depth = (typeof n.level === 'number' ? n.level : 1);
            if (n._depth > maxDepth) maxDepth = n._depth;
          });
        })();

        // Branch = the Tier-1 ancestor each node hangs off (its "solar system").
        function branchOf(n) {
          var cur = n, guard = 0;
          while (cur && cur.parentId != null && cur._depth > 1 && guard < 100000) {
            cur = nodeById[cur.parentId]; guard++;
          }
          return cur ? cur.id : n.id;
        }
        var branchAngle = {};
        (function assignBranches() {
          var hubs = childrenByParent[ROOT_ID] || [];
          for (var i = 0; i < hubs.length; i++) {
            branchAngle[hubs[i].id] = (2 * Math.PI * i) / Math.max(1, hubs.length) - Math.PI / 2;
          }
          DATA.nodes.forEach(function (n) { n._branch = branchOf(n); });
        })();

        // ── Depth-driven styling (infinite) ─────────────────────────────────
        var BLUE = ['#1E3A8A','#1D4ED8','#2563EB','#3B82F6','#38BDF8','#60A5FA','#7DD3FC','#93C5FD','#BFDBFE'];
        function colorOf(n) {
          if (n.isAlert) return '#EF4444';
          if (n._depth === 0) return '#1E3A8A';
          var i = n._depth; if (i >= BLUE.length) i = BLUE.length - 1;
          return BLUE[i];
        }
        function radiusOf(n) {
          if (n._depth === 0) return 15;
          if (n.isAlert) return 7.5;
          if (n._depth === 1) return 10.5;
          if (n._depth === 2) return 8;
          var r = 7 - (n._depth - 3) * 0.55;
          return r < 4.5 ? 4.5 : r;
        }
        function minZoomOf(n) {
          if (n._depth === 0) return 0;
          if (n.isAlert) return 1.15;
          if (n._depth === 1) return 0.45;
          if (n._depth === 2) return 0.9;
          if (n._depth === 3) return 1.45;
          return 1.9;
        }
        DATA.nodes.forEach(function (n) { n._color = colorOf(n); n._r = radiusOf(n); n._mz = minZoomOf(n); });

        function post(payload) {
          if (window.ReactNativeWebView) {
            window.ReactNativeWebView.postMessage(JSON.stringify(payload));
          }
        }

        function clearPins() {
          DATA.nodes.forEach(function (n) {
            if (n.id !== ROOT_ID) { n.fx = undefined; n.fy = undefined; }
          });
        }
        function enforceRoot() {
          if (!rootNode) return;
          rootNode.fx = 0; rootNode.fy = 0; rootNode.x = 0; rootNode.y = 0;
          rootNode.vx = 0; rootNode.vy = 0;
        }

        // ── Focus / branch highlighting ─────────────────────────────────────
        function computeHighlight(id) {
          var set = {}; set[id] = true;
          (function rec(pid) {
            var kids = childrenByParent[pid] || [];
            for (var i = 0; i < kids.length; i++) {
              if (!set[kids[i].id]) { set[kids[i].id] = true; rec(kids[i].id); }
            }
          })(id);
          var nb = neighbors[id] || {};
          Object.keys(nb).forEach(function (k) { set[k] = true; });
          var cur = nodeById[id], guard = 0;
          while (cur && cur.parentId != null && guard < 100000) { set[cur.parentId] = true; cur = nodeById[cur.parentId]; guard++; }
          return set;
        }
        function setFocus(id) {
          state.focus = id;
          state.hl = computeHighlight(id);
          var n = nodeById[id];
          if (n && n.x != null) {
            Graph.centerAt(n.x, n.y, 700);
            var z = Graph.zoom();
            Graph.zoom(Math.max(2.4, z), 700);
          }
        }
        function clearFocus() {
          state.focus = null; state.hl = null;
          setTimeout(function () { Graph.zoomToFit(600, 50); }, 30);
        }

        // ── d3-force configuration (force layout) ───────────────────────────
        function clusterForce() {
          var strength = 0.06;
          function force(alpha) {
            var s = state.spacing;
            for (var i = 0; i < DATA.nodes.length; i++) {
              var n = DATA.nodes[i];
              if (n._depth === 0 || n.fx != null) continue;
              var ang = branchAngle[n._branch];
              if (ang == null) continue;
              var R = (70 + n._depth * 60) * s;
              n.vx += (R * Math.cos(ang) - n.x) * strength * alpha;
              n.vy += (R * Math.sin(ang) - n.y) * strength * alpha;
            }
          }
          force.initialize = function () {};
          return force;
        }
        function configForce() {
          var s = state.spacing;
          try {
            Graph.d3Force('charge')
              .strength(function (n) { return (n._depth <= 1 ? -180 : -55) * s; })
              .distanceMax(320 * s);
            Graph.d3Force('link')
              .distance(function (l) {
                var d = Math.max((l.source && l.source._depth) || 0, (l.target && l.target._depth) || 0);
                if (l.isCrossLink) return 165 * s;
                if (d <= 1) return 105 * s;
                var dd = d > 6 ? 6 : d;
                return Math.max(22, 72 - dd * 8) * s;
              })
              .strength(function (l) { return l.isCrossLink ? 0.04 : 0.82; });
          } catch (e) { rnPost({ type: 'log', msg: 'force base: ' + e }); }
          if (d3lib) {
            try { Graph.d3Force('collide', d3lib.forceCollide(function (n) { return n._r + 5; }).iterations(2).strength(0.9)); } catch (e) {}
            try {
              Graph.d3Force('radial', d3lib.forceRadial(function (n) { return n._depth === 0 ? 0 : (70 + n._depth * 60) * s; }, 0, 0)
                .strength(function (n) { return n._depth === 0 ? 0 : 0.16; }));
            } catch (e) {}
            try { Graph.d3Force('x', d3lib.forceX(0).strength(0.02)); } catch (e) {}
            try { Graph.d3Force('y', d3lib.forceY(0).strength(0.02)); } catch (e) {}
            try { Graph.d3Force('cluster', clusterForce()); } catch (e) {}
          }
        }
        function softenForces() {
          // Nodes are pinned in radial/tree, so neutralize dynamic forces.
          try { Graph.d3Force('charge').strength(0); } catch (e) {}
          try { Graph.d3Force('link').strength(0); } catch (e) {}
          if (d3lib) {
            try { Graph.d3Force('radial', null); } catch (e) {}
            try { Graph.d3Force('cluster', null); } catch (e) {}
            try { Graph.d3Force('x', null); } catch (e) {}
            try { Graph.d3Force('y', null); } catch (e) {}
          }
        }

        // ── Pinned layouts (recursive → arbitrary depth & branching) ────────
        function placeOrphans() {
          var s = state.spacing;
          var orph = DATA.nodes.filter(function (n) { return !n._reached && n.id !== ROOT_ID; });
          var R = (maxDepth + 2) * 95 * s;
          for (var i = 0; i < orph.length; i++) {
            var a = (2 * Math.PI * i) / Math.max(1, orph.length);
            orph[i].fx = R * Math.cos(a); orph[i].fy = R * Math.sin(a);
            orph[i].x = orph[i].fx; orph[i].y = orph[i].fy;
          }
        }
        function layoutRadial() {
          var s = state.spacing, ringStep = 95 * s;
          function assign(node, a0, a1) {
            var ang = (a0 + a1) / 2, R = node._depth * ringStep;
            node.fx = R * Math.cos(ang); node.fy = R * Math.sin(ang);
            node.x = node.fx; node.y = node.fy;
            var kids = childrenByParent[node.id] || [];
            if (!kids.length) return;
            var span = (a1 - a0) / kids.length;
            for (var i = 0; i < kids.length; i++) assign(kids[i], a0 + i * span, a0 + (i + 1) * span);
          }
          var root = nodeById[ROOT_ID];
          if (root) {
            root.fx = 0; root.fy = 0; root.x = 0; root.y = 0;
            var hubs = childrenByParent[root.id] || [];
            var span = (2 * Math.PI) / Math.max(1, hubs.length);
            for (var i = 0; i < hubs.length; i++) assign(hubs[i], i * span, (i + 1) * span);
          }
          placeOrphans();
        }
        function layoutTree() {
          var s = state.spacing, gapX = 64 * s, gapY = 110 * s, counter = { v: 0 };
          function place(node) {
            var kids = childrenByParent[node.id] || [];
            if (!kids.length) { node.fx = counter.v * gapX; counter.v++; }
            else {
              for (var i = 0; i < kids.length; i++) place(kids[i]);
              node.fx = (kids[0].fx + kids[kids.length - 1].fx) / 2;
            }
            node.fy = node._depth * gapY; node.x = node.fx; node.y = node.fy;
          }
          var root = nodeById[ROOT_ID];
          if (root) {
            place(root);
            var dx = root.fx;
            DATA.nodes.forEach(function (n) { if (n.fx != null) { n.fx -= dx; n.x = n.fx; } });
            root.fx = 0; root.x = 0;
          }
          placeOrphans();
        }

        function applyLayout() {
          if (state.layout === 'force') {
            clearPins(); configForce(); Graph.d3ReheatSimulation();
          } else if (state.layout === 'radial') {
            layoutRadial(); softenForces(); Graph.d3ReheatSimulation();
          } else if (state.layout === 'tree') {
            layoutTree(); softenForces(); Graph.d3ReheatSimulation();
          }
          enforceRoot();
          setTimeout(function () { Graph.zoomToFit(500, 50); }, 80);
        }

        window.applyControl = function (str) {
          try {
            var m = JSON.parse(str);
            if (m.type === 'layout') { clearFocus(); state.layout = m.value; applyLayout(); }
            else if (m.type === 'spacing') { state.spacing = m.value; applyLayout(); }
            else if (m.type === 'reset') {
              clearFocus(); state.layout = 'force'; state.spacing = 1; clearPins(); applyLayout();
            } else if (m.type === 'fit') { Graph.zoomToFit(450, 45); }
            else if (m.type === 'clearFocus') { clearFocus(); }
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
            // Custom link rendering: solid grey tree links vs glowing animated cross-links.
            .linkCanvasObjectMode(function () { return 'replace'; })
            .linkCanvasObject(function (link, ctx, scale) {
              var s = link.source, t = link.target;
              if (!s || !t || s.x == null || t.x == null) return;
              var dim = state.hl && (!state.hl[lid(s)] || !state.hl[lid(t)]);
              var now = performance.now() / 1000;
              ctx.save();
              if (link.isCrossLink) {
                var a = dim ? 0.05 : (0.45 + 0.35 * Math.sin(now * 3));
                ctx.strokeStyle = 'rgba(37,99,235,' + a + ')';
                ctx.lineWidth = dim ? 0.7 : 1.7;
                ctx.shadowColor = 'rgba(56,189,248,0.9)';
                ctx.shadowBlur = dim ? 0 : 9;
                ctx.setLineDash([5, 4]);
                ctx.lineDashOffset = -(now * 22) % 1000;
              } else {
                ctx.strokeStyle = dim ? 'rgba(148,163,184,0.07)' : 'rgba(148,163,184,0.38)';
                ctx.lineWidth = dim ? 0.5 : 0.95;
                ctx.setLineDash([]);
              }
              ctx.beginPath();
              ctx.moveTo(s.x, s.y); ctx.lineTo(t.x, t.y); ctx.stroke();
              ctx.restore();
            })
            // Directional particles flow only across semantic cross-silo links.
            .linkDirectionalParticles(function (l) {
              if (state.hl && (!state.hl[lid(l.source)] || !state.hl[lid(l.target)])) return 0;
              return l.isCrossLink ? 3 : 0;
            })
            .linkDirectionalParticleWidth(2.2)
            .linkDirectionalParticleSpeed(0.006)
            .linkDirectionalParticleColor(function () { return '#38BDF8'; })
            .nodeCanvasObject(function (node, ctx, globalScale) {
              var dim = state.hl && !state.hl[node.id];
              var now = performance.now() / 1000;
              var r = node._r;
              if (node.isAlert) r = r * (1 + 0.22 * Math.sin(now * 4));

              ctx.save();
              if (dim) ctx.globalAlpha = 0.13;

              if (node._depth === 0) { ctx.shadowColor = '#2563EB'; ctx.shadowBlur = 20; }
              else if (node.isAlert && !dim) { ctx.shadowColor = '#EF4444'; ctx.shadowBlur = 10 + 9 * (0.5 + 0.5 * Math.sin(now * 4)); }

              ctx.beginPath();
              ctx.arc(node.x, node.y, r, 0, 2 * Math.PI, false);
              ctx.fillStyle = node._color;
              ctx.fill();
              ctx.shadowBlur = 0;

              if (node._depth === 0) { ctx.lineWidth = 1.8; ctx.strokeStyle = '#0F172A'; ctx.stroke(); }
              else if (node.isAlert) { ctx.lineWidth = 1.4; ctx.strokeStyle = '#B91C1C'; ctx.stroke(); }
              else if (node._depth >= 3) { ctx.lineWidth = 0.7; ctx.strokeStyle = '#93C5FD'; ctx.stroke(); }

              var focused = state.focus && state.focus === node.id;
              if (focused) {
                ctx.lineWidth = 2.4 / globalScale; ctx.strokeStyle = '#F59E0B';
                ctx.beginPath(); ctx.arc(node.x, node.y, r + 3.5, 0, 2 * Math.PI, false); ctx.stroke();
              }

              if (!dim && globalScale >= node._mz) {
                var fontSize = (node._depth === 0 ? 14 : 11) / globalScale;
                ctx.font = '600 ' + fontSize + 'px Sans-Serif';
                ctx.textAlign = 'center';
                ctx.textBaseline = 'top';
                ctx.fillStyle = node.isAlert ? '#B91C1C' : '#0F172A';
                ctx.fillText(node.label, node.x, node.y + r + fontSize * 0.4);
              }
              ctx.restore();
            })
            .nodePointerAreaPaint(function (node, color, ctx) {
              var r = (node._r || 6) + 4;
              ctx.fillStyle = color;
              ctx.beginPath();
              ctx.arc(node.x, node.y, r, 0, 2 * Math.PI, false);
              ctx.fill();
            })
            .onNodeClick(function (node) {
              post({
                type: 'select', id: node.id, label: node.label, group: node.group,
                level: node.level, isAlert: !!node.isAlert, nodeType: node.nodeType || null
              });
              var hasKids = !!(childrenByParent[node.id] && childrenByParent[node.id].length);
              if (hasKids) { setFocus(node.id); }
              else if (node.x != null) { Graph.centerAt(node.x, node.y, 600); }
            })
            .onNodeDrag(function (node) {
              if (node.id === ROOT_ID) { node.fx = 0; node.fy = 0; }
            })
            .onBackgroundClick(function () { clearFocus(); post({ type: 'deselect' }); });

          Graph.graphData(DATA);
          DATA.nodes.forEach(function (n) { if (n.id === ROOT_ID) rootNode = n; });
          enforceRoot();
          Graph.onEngineTick(enforceRoot);

          Graph.d3VelocityDecay(0.42);
          Graph.d3AlphaDecay(maxDepth > 6 ? 0.012 : 0.018);
          Graph.cooldownTime(maxDepth > 6 ? 9000 : 6500);
          // Re-fit once the simulation settles so nodes are always framed.
          Graph.onEngineStop(function () { if (!state.focus) Graph.zoomToFit(500, 60); });

          function resize() { Graph.width(window.innerWidth).height(window.innerHeight); }
          window.addEventListener('resize', resize);
          resize();

          applyLayout();
          post({ type: 'ready' });
        }

        try { start(); } catch (e) { rnPost({ type: 'log', msg: 'start() failed: ' + e }); }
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
  label: string;
  group: NodeGroup;
  level: number;
  isAlert: boolean;
  nodeType?: string | null;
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
              {node.nodeType && node.nodeType !== "Section"
                ? node.nodeType
                : TIER_LABELS[node.group]}
            </Text>
          </View>
          <Text className="mt-2 text-xl font-bold text-text-primary">
            {node.label}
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
  const { data: payload, isLoading, isError, refetch } = useBrainGraph();
  const [selectedNode, setSelectedNode] = useState<SelectedNode | null>(null);
  const [ready, setReady] = useState(false);
  const [showControls, setShowControls] = useState(false);
  const [layout, setLayout] = useState<LayoutMode>("force");
  const [spacing, setSpacing] = useState(1);

  const html = useMemo(
    () => (payload ? buildGraphHtml(payload) : ""),
    [payload],
  );

  const connections = useMemo(() => {
    if (!selectedNode || !payload) return [];
    const labelById = new Map(payload.nodes.map((n) => [n.id, n.label]));
    const names = new Set<string>();
    payload.links.forEach((link) => {
      if (link.source === selectedNode.id)
        names.add(labelById.get(link.target) ?? link.target);
      if (link.target === selectedNode.id)
        names.add(labelById.get(link.source) ?? link.source);
    });
    return Array.from(names);
  }, [selectedNode, payload]);

  const sendControl = (payloadObj: Record<string, unknown>) => {
    const json = JSON.stringify(payloadObj);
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
      const msg = JSON.parse(event.nativeEvent.data);
      if (msg.type === "log") {
        console.log("[HealthBrain WebView]", msg.msg);
      } else if (msg.type === "ready") {
        setReady(true);
      } else if (msg.type === "select") {
        setSelectedNode({
          id: msg.id,
          label: msg.label,
          group: msg.group,
          level: msg.level,
          isAlert: !!msg.isAlert,
          nodeType: msg.nodeType ?? null,
        });
      } else if (msg.type === "deselect") {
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
          Your living knowledge web — infinitely deep. Tap a hub to focus its branch.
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
        {isError ? (
          <View className="flex-1 items-center justify-center p-6">
            <ErrorState onRetry={() => refetch()} message="Couldn't load your graph." />
          </View>
        ) : payload ? (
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
        ) : null}

        {!ready || isLoading ? (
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
          onClose={() => {
            setSelectedNode(null);
            sendControl({ type: "clearFocus" });
          }}
        />
      ) : null}
    </SafeAreaView>
  );
}
