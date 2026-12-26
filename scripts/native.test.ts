import { describe, expect, it } from "vitest";
import { checks } from "./fixtures/native/checks.js";
import { createNativeForm } from "./fixtures/native/form.js";

describe("native form", () => {
  it.each(Object.entries(checks))("%s", (_, check) => {
    expect(() => check(createNativeForm)).not.toThrow();
  });
});
