import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // The Solid adapter compiles JSX differently for its server rendering and
    // hydration tests, so each has a project of its own, and each of those
    // runs again on Solid 1.8 and the newest 1.x. The React adapter's
    // compatibility suite has one project per React version.
    projects: [
      "packages/*",
      "packages/react/vitest.react-*.config.ts",
      "packages/solid/vitest.ssr.config.ts",
      "packages/solid/vitest.hydrate.config.ts",
      "packages/solid/vitest.solid-*.config.ts",
      "e2e/vitest.config.ts",
      "apps/docs/vitest.config.ts",
      "comparisons/vitest.config.ts",
      "comparisons/business-app/vitest.config.ts",
      "scripts/vitest.config.ts",
    ],
  },
});
