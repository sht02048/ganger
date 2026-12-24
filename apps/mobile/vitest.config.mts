import { fileURLToPath } from "node:url";
import { defineProject } from "vitest/config";

import { reactCompilerForTests } from "./react-compiler.mjs";

const esmEntry = (name: string) =>
  fileURLToPath(new URL(`./node_modules/${name}/lib/module/index.js`, import.meta.url));

export default defineProject({
  plugins: [reactCompilerForTests()],
  define: { __DEV__: "true" },
  resolve: {
    alias: [
      { find: /^react-native$/, replacement: "react-native-web" },
      {
        find: /^expo$/,
        replacement: fileURLToPath(new URL("./src/testing/expo.ts", import.meta.url)),
      },
      {
        find: /^expo-crypto$/,
        replacement: fileURLToPath(new URL("./src/testing/expo-crypto.ts", import.meta.url)),
      },
      {
        find: /^\.\/system-sheet$/,
        replacement: fileURLToPath(new URL("./src/design/system-sheet.tsx", import.meta.url)),
      },
      {
        find: /^\.\/system-menu$/,
        replacement: fileURLToPath(new URL("./src/design/system-menu.tsx", import.meta.url)),
      },
      {
        find: /^@expo\/ui\/swift-ui$/,
        replacement: fileURLToPath(new URL("./src/testing/expo-ui-swift-ui.tsx", import.meta.url)),
      },
      {
        find: /^@expo\/ui\/swift-ui\/modifiers$/,
        replacement: fileURLToPath(new URL("./src/testing/expo-ui-modifiers.ts", import.meta.url)),
      },
      { find: /^react-native-svg$/, replacement: esmEntry("react-native-svg") },
      {
        find: /^react-native-safe-area-context$/,
        replacement: esmEntry("react-native-safe-area-context"),
      },
    ],
    extensions: [
      ".web.tsx",
      ".web.ts",
      ".web.jsx",
      ".web.js",
      ".tsx",
      ".ts",
      ".jsx",
      ".js",
      ".json",
    ],
  },
  test: {
    name: "mobile",
    include: ["src/**/*.test.{ts,tsx}", "*.test.ts"],
    server: {
      deps: {
        inline: [
          /react-native-web/,
          /react-native-svg/,
          /lucide-react-native/,
          /react-native-safe-area-context/,
          /expo-glass-effect/,
        ],
      },
    },
  },
});
