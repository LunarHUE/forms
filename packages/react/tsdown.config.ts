import { libraryBuild } from "../../tsdown.base.ts";

// Runtime tests and their helpers live under src too, as .test.tsx files and src/test.
// Only ESM sees the root imports map directly. CommonJS reaches it through
// react-runtime.cjs so the consuming app still chooses the React condition.
export default libraryBuild().map((config) => ({
  ...config,
  // tsdown can mark dependencies external before resolveId runs. Rewrite
  // the external specifier when emitting the CommonJS files instead.
  ...(config.format === "cjs" && { outputOptions: { paths: { "#lunarhue/react": "../../react-runtime.cjs" } } }),
  entry: [...(Array.isArray(config.entry) ? config.entry : []), "!src/**/*.test.tsx", "!src/test/**"],
  plugins: [
    ...(Array.isArray(config.plugins) ? config.plugins : []),
    {
      name: "lunarhue:react-import",
      resolveId: (source: string) => (source === "#lunarhue/react" ? { id: source, external: true } : null),
    },
  ],
}));
