import { afterEach, expect, it, vi } from "vitest";
import { misuse } from "./misuse.js";

afterEach(() => {
  vi.unstubAllEnvs();
});

it("names the packaged guide in development", () => {
  vi.stubEnv("NODE_ENV", "development");
  expect(misuse("Wrong.").message).toBe("Wrong. See node_modules/@lunarhue/forms-solid/skills/forms-solid/SKILL.md");
});

it("leaves the message alone in production", () => {
  vi.stubEnv("NODE_ENV", "production");
  expect(misuse("Wrong.").message).toBe("Wrong.");
});

it("works without a process global", () => {
  vi.stubGlobal("process", undefined);
  const { message } = misuse("Wrong.");
  // Now, since Vitest needs it too.
  vi.unstubAllGlobals();
  expect(message).toBe("Wrong.");
});
