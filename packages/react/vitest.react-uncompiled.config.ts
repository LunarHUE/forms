import { configDefaults } from "vitest/config";
import compiled from "./vitest.config.ts";

// The main suite without the React Compiler, which is how the package is
// published and how an app that doesn't use the Compiler runs it.
export default {
  ...compiled,
  plugins: [],
  test: {
    ...compiled.test,
    name: "@lunarhue/forms-react (uncompiled)",
    // It checks the Compiler's output.
    exclude: [...configDefaults.exclude, "src/__tests__/compiler.test.tsx"],
    // The main project runs the type tests.
    typecheck: { enabled: false },
  },
};
