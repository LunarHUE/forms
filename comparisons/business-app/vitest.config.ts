import { defineProject } from "vitest/config";

// Tests of the build and its measurements. They write their own small app to a
// temporary folder, so they pass without app/ or implementations/.
export default defineProject({
  root: import.meta.dirname,
  test: {
    name: "@lunarhue/forms-business-app",
    include: ["scripts/*.test.ts"],
    testTimeout: 60_000,
  },
});
