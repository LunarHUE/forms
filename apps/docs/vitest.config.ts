import { fileURLToPath } from "node:url";

import { defineProject } from "vitest/config";

// Unit tests of the docs' modules: URLs, navigation, the settings store and
// the MDX plugins. Pages are checked by the build.
export default defineProject({
  // tsconfig.json's path, which Astro resolves on its own.
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: {
    name: "@lunarhue/forms-docs",
    include: ["src/**/*.test.ts", "integrations/**/*.test.ts"],
  },
});
