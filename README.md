# HealthNode

A clean, production-ready **Expo SDK 54** boilerplate with **Expo Router** bottom-tab
navigation and **NativeWind v4** (Tailwind CSS). Runs in **Expo Go (SDK 54)** with
no native build step.

## Stack (Expo SDK 54)

| Package           | Version (resolved by Expo) |
| ----------------- | -------------------------- |
| `expo`            | `~54.0.0`                  |
| `react`           | `19.1.0`                   |
| `react-native`    | `0.81.x`                   |
| `expo-router`     | `~6.0.0`                   |
| `nativewind`      | `^4.x`                     |
| `tailwindcss`     | `^3.4.x`                   |

> **Note:** SDK 54 ships **React 19.1.0 + RN 0.81** (not RN 0.76 / React 18.3.1,
> which is SDK 52). **NativeWind v4** is required — v2 is incompatible with React 19.

## Setup

Run these from the project root (`d:\ReactNative\HealthNode`).

```bash
# 1. Install dependencies
npm install

# 2. Pin EVERY package to the exact version SDK 54 expects (the safety net).
#    This is the single source of truth for zero dependency mismatches.
npx expo install --fix

# 3. Start the dev server
npx expo start
```

Then scan the QR code with **Expo Go (Client 54.x / SDK 54)**.

If Metro caches an old bundle after dependency changes, restart with:

```bash
npx expo start -c
```

## NativeWind v4 peer dependencies (already included)

NativeWind v4 on SDK 54 needs a few companions that are easy to miss. They are
already in `package.json`, but if you rebuild from scratch, install them with:

```bash
npx expo install react-native-reanimated react-native-worklets
npm install react-native-css-interop@0.2.5 --save-exact   # hoist to top level
```

- `react-native-reanimated` + `react-native-worklets` — SDK 54's `babel-preset-expo`
  auto-enables the worklets Babel plugin; without these the bundle throws
  `Cannot find module 'react-native-worklets/plugin'`.
- `react-native-css-interop` is a dependency of `nativewind`, but npm sometimes
  nests it under `nativewind/node_modules`, breaking
  `react-native-css-interop/jsx-runtime` resolution. Pinning it at the top level
  fixes it.
- `babel-preset-expo` must be resolvable (it is referenced by `babel.config.js`).

## File tree

```
HealthNode/
├── app/
│   ├── _layout.tsx              # Root stack + providers; imports global.css
│   └── (tabs)/
│       ├── _layout.tsx          # Bottom tab bar (4 tabs, dark theme)
│       ├── index.tsx            # Dashboard (Vault Status: Encrypted card)
│       ├── brain.tsx            # Health Brain (WebView placeholder)
│       ├── approvals.tsx        # Approvals
│       └── copilot.tsx          # AI Copilot
├── components/
│   ├── Card.tsx                 # Bordered card (className demo)
│   ├── ScreenContainer.tsx      # Safe-area dark screen shell
│   └── ScreenHeader.tsx         # Page title block
├── constants/
│   └── theme.ts                 # Color tokens shared with tailwind.config.js
├── global.css                   # Tailwind directives (Metro input)
├── tailwind.config.js           # NativeWind preset + custom palette
├── babel.config.js              # babel-preset-expo + nativewind/babel
├── metro.config.js              # withNativeWind wrapper
├── nativewind-env.d.ts          # className typing for RN components
├── tsconfig.json                # strict + @/* path alias
├── app.json                     # Expo config (expo-router plugin, dark UI)
└── package.json
```

## Adding the node graph (Health Brain)

The `brain.tsx` screen contains a sized `<View>` placeholder. To render the
interactive graph later:

```bash
npx expo install react-native-webview
```

```tsx
import { WebView } from "react-native-webview";
// Replace the placeholder View's children with:
<WebView source={{ uri: GRAPH_URL }} style={{ flex: 1 }} />
```
