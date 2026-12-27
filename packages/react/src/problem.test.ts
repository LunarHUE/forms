import { afterEach, expect, it, vi } from "vitest";

const load = async () => {
  vi.resetModules();
  return import("./problem.js");
};

afterEach(() => {
  vi.unstubAllEnvs();
});

it("names the packaged guide in development", async () => {
  vi.stubEnv("NODE_ENV", "development");
  expect((await load()).problem("form:definition")).toBe(
    "@lunarhue/forms-react: useForm takes a definition from `define`. See node_modules/@lunarhue/forms-react/skills/forms-react/SKILL.md or https://forms.lunarhue.dev/errors#react:form:definition",
  );
});

it("keeps only the code in production", async () => {
  vi.stubEnv("NODE_ENV", "production");
  expect((await load()).problem("form:definition")).toBe("@lunarhue/forms-react: form:definition");
});
