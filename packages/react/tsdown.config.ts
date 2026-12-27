import { libraryBuild } from "../../tsdown.base.ts";

// Runtime tests and their helpers live under src too, as .test.tsx files and src/test.
// Only ESM sees the root imports map directly. CommonJS reaches it through
// react-runtime.cjs so the consuming app still chooses the React condition.
export default libraryBuild().map((config) => ({
  ...config,
  entry: [...(Array.isArray(config.entry) ? config.entry : []), "!src/**/*.test.tsx", "!src/test/**"],
  plugins: [
    ...(Array.isArray(config.plugins) ? config.plugins : []),
    {
      name: "lunarhue:react-import",
      resolveId: (source: string) => source === "#lunarhue/react"
        ? { id: config.format === "cjs" ? "../../react-runtime.cjs" : source, external: true }
        : null,
    },
  ],
}));
