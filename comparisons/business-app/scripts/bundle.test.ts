import { describe, expect, it } from "vitest";

import { bundle, entryCode } from "./bundle.ts";
import type { PageId } from "./config.ts";
import { createProject, rhf } from "./fixture.ts";

const REEXPORT = "export { default } from './account';";

const build = (login: string, pages: PageId[] = ["login", "account"]) => {
  const project = createProject({
    "implementations/rhf/login.tsx": login,
    "implementations/tanstack/plain.ts": "export const x = 1;",
  });
  return bundle(project, rhf, pages);
};

describe("bundle", () => {
  it("lists only the included pages in the entry", () => {
    const code = entryCode(createProject(), rhf, ["login", "account"]);
    expect(code.match(/lazy\(\(\) => import\(/g)).toHaveLength(2);
    expect(code).not.toContain("create-customer");
  });

  it("refuses other libraries, implementations and pages", async () => {
    await expect(build('import "@tanstack/react-form";' + REEXPORT)).rejects.toThrow("belongs to TanStack Form");
    await expect(build('import "../tanstack/plain";' + REEXPORT)).rejects.toThrow("another implementation");
    await expect(build(REEXPORT, ["login"])).rejects.toThrow("loads the page account");
    await expect(build("export default () => null;", ["login"])).rejects.toThrow("never loads react-hook-form");
    const leaky = createProject({ "app/App.tsx": 'import "react-hook-form"; export default () => null;' });
    await expect(bundle(leaky, undefined, [])).rejects.toThrow("The empty shell loads react-hook-form");
  });

  it("gives the same result twice", async () => {
    const project = createProject();
    const first = await bundle(project, rhf, ["login", "account"]);
    const second = await bundle(project, rhf, ["login", "account"]);
    expect(second.output).toEqual(first.output);
  });
});
