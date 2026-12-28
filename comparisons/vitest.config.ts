import { defaultServerConditions } from "vite";
import { defineProject } from "vitest/config";

// The two servers of the search scenario. apps/docs/tests checks the forms in a browser.
export default defineProject({
  // Tests the library's source, so they need no package build.
  ssr: { noExternal: [/^@lunarhue\//], resolve: { conditions: ["@lunarhue/source", ...defaultServerConditions] } },
  test: {
    name: "@lunarhue/forms-comparisons",
    include: ["search/**/*.test.ts"],
  },
});
