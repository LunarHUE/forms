import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { frameworks } from "../contract/frameworks.js";
import { type FrameworkApp, isDocs, pickFrameworks, type WorkspacePackage } from "./pick.js";
import { readWorkspace } from "./workspace.js";

// A workspace shaped like the real one, with two React majors sharing one
// app, and a pretend Svelte app as a third framework, so "React and Solid
// changed" can be shown to skip it.
const packages: WorkspacePackage[] = [
  { name: "core", dir: "packages/core", dependsOn: [] },
  { name: "react", dir: "packages/react", dependsOn: ["core"] },
  { name: "solid", dir: "packages/solid", dependsOn: ["core"] },
  { name: "svelte", dir: "packages/svelte", dependsOn: ["core"] },
  { name: "docs", dir: "apps/docs", dependsOn: ["core", "react", "solid"] },
  { name: "e2e", dir: "e2e", dependsOn: [] },
  { name: "e2e-react-shared", dir: "e2e/apps/react-shared", dependsOn: ["e2e", "react"] },
  { name: "e2e-react18", dir: "e2e/apps/react18", dependsOn: ["e2e", "e2e-react-shared"] },
  { name: "e2e-react19", dir: "e2e/apps/react19", dependsOn: ["e2e", "e2e-react-shared"] },
  { name: "e2e-solid-shared", dir: "e2e/apps/solid-shared", dependsOn: ["e2e", "solid"] },
  { name: "e2e-solid2", dir: "e2e/apps/solid2", dependsOn: ["e2e", "e2e-solid-shared"] },
  { name: "e2e-svelte", dir: "e2e/apps/svelte", dependsOn: ["e2e", "svelte"] },
];

const apps: FrameworkApp[] = [
  { framework: "react18", packageName: "e2e-react18" },
  { framework: "react19", packageName: "e2e-react19" },
  { framework: "solid2", packageName: "e2e-solid2" },
  { framework: "svelte", packageName: "e2e-svelte" },
];

const pick = (...changed: string[]) => pickFrameworks(changed, packages, apps).frameworks;

describe("pickFrameworks", () => {
  it.each([
    ["core", "packages/core/src/index.ts"],
    ["a spec", "e2e/specs/rows.spec.ts"],
    ["the shared data", "e2e/contract/scenarios/rows.ts"],
    ["the suite's config", "e2e/playwright.config.ts"],
    ["root config", "tsconfig.base.json"],
    ["the root package.json", "package.json"],
    ["the lockfile", "bun.lock"],
    ["a package that is gone from the workspace", "packages/removed/src/index.ts"],
    ["a file in a directory that isn't a package", ".github/workflows/ci.yml"],
  ])("runs every framework when %s changes", (_, file) => {
    expect(pick(file)).toEqual(["react18", "react19", "solid2", "svelte"]);
  });

  it("runs every React major, and nothing else, when only the React adapter changes", () => {
    expect(pick("packages/react/src/rows.ts", "packages/react/src/field-state.ts")).toEqual(["react18", "react19"]);
  });

  it("runs Solid alone when only the Solid adapter changes", () => {
    expect(pick("packages/solid/src/rows.ts")).toEqual(["solid2"]);
  });

  it("runs React and Solid, and skips Svelte, when both of those adapters change", () => {
    expect(pick("packages/react/src/rows.ts", "packages/solid/src/rows.ts")).toEqual(["react18", "react19", "solid2"]);
  });

  it("runs every major of a framework whose shared app changed", () => {
    expect(pick("e2e/apps/react-shared/src/pages/rows.tsx")).toEqual(["react18", "react19"]);
    expect(pick("e2e/apps/solid-shared/src/pages/rows.tsx")).toEqual(["solid2"]);
  });

  it("runs one major alone when only its own package changed", () => {
    expect(pick("e2e/apps/react18/src/entry-client.tsx")).toEqual(["react18"]);
  });

  it("runs a third framework on its own", () => {
    expect(pick("packages/svelte/src/index.ts")).toEqual(["svelte"]);
  });

  it("runs nothing for docs alone, wherever they are", () => {
    expect(pick("CONTRIBUTING.md", "README.md", "packages/react/README.md", ".changeset/brave-cats.md")).toEqual([]);
  });

  it("ignores docs next to code", () => {
    expect(pick("packages/solid/README.md", "packages/solid/src/rows.ts")).toEqual(["solid2"]);
  });

  it("runs nothing for a package no app depends on", () => {
    expect(pick("apps/docs/src/pages/index.astro")).toEqual([]);
  });

  it("runs nothing when nothing changed", () => {
    expect(pickFrameworks([], packages, apps)).toEqual({ frameworks: [], reasons: ["Nothing changed."] });
  });

  it("throws when there are no apps, which would pass without running anything", () => {
    expect(() => pickFrameworks(["bun.lock"], packages, [])).toThrow("There are no apps to pick from.");
  });

  it("says why it ran each framework and skipped the others", () => {
    expect(pickFrameworks(["packages/core/src/attach.ts"], packages, apps).reasons).toEqual([
      "react18: core changed (packages/core/src/attach.ts), and e2e-react18 depends on it through e2e-react-shared, react.",
      "react19: core changed (packages/core/src/attach.ts), and e2e-react19 depends on it through e2e-react-shared, react.",
      "solid2: core changed (packages/core/src/attach.ts), and e2e-solid2 depends on it through e2e-solid-shared, solid.",
      "svelte: core changed (packages/core/src/attach.ts), and e2e-svelte depends on it through svelte.",
    ]);
    expect(pickFrameworks(["packages/react/src/rows.ts"], packages, apps).reasons).toEqual([
      "react18: react changed (packages/react/src/rows.ts), and e2e-react18 depends on it through e2e-react-shared.",
      "react19: react changed (packages/react/src/rows.ts), and e2e-react19 depends on it through e2e-react-shared.",
      "solid2: skipped, nothing e2e-solid2 depends on changed.",
      "svelte: skipped, nothing e2e-svelte depends on changed.",
    ]);
    expect(pickFrameworks(["bun.lock"], packages, apps).reasons).toEqual([
      "Everything: bun.lock is outside every workspace package.",
    ]);
    expect(pickFrameworks(["CONTRIBUTING.md"], packages, apps).reasons).toEqual(["Only docs changed (1 files)."]);
  });

  it("puts a file in the innermost of two nested packages", () => {
    expect(pick("e2e/apps/react19/vite.config.ts")).toEqual(["react19"]);
    expect(pick("e2e/vite.base.ts")).toEqual(["react18", "react19", "solid2", "svelte"]);
  });
});

describe("isDocs", () => {
  it.each([
    "README.md",
    "packages/core/CHANGELOG.md",
    ".changeset/x.md",
    "LICENSE",
    ".github/ISSUE_TEMPLATE/bug.yml",
  ])("counts %s as docs", (file) => expect(isDocs(file)).toBe(true));

  it.each([
    "package.json",
    "packages/core/src/index.ts",
    "docs-site/index.ts",
    "apps/docs/src/content/docs/install.mdx",
    "e2e/contract/styles.css",
    ".github/workflows/ci.yml",
  ])("counts %s as code", (file) => expect(isDocs(file)).toBe(false));
});

describe("readWorkspace", () => {
  const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
  const workspace = readWorkspace(root);
  const named = (name: string) => workspace.find((entry) => entry.name === name);

  it("reads every app's dependencies from its package.json", () => {
    expect(named("@lunarhue/forms-e2e-react-shared")?.dependsOn).toEqual(
      expect.arrayContaining(["@lunarhue/forms-e2e", "@lunarhue/forms-react"]),
    );
    expect(named("@lunarhue/forms-e2e-solid-shared")?.dependsOn).toEqual(
      expect.arrayContaining(["@lunarhue/forms-e2e", "@lunarhue/forms-solid"]),
    );
  });

  it("maps the real workspace the way the table in issue 69 says", () => {
    // Every major's package is named after it and depends on its framework's shared app.
    const realApps: FrameworkApp[] = frameworks.map((framework) => ({
      framework: framework.name,
      packageName: `@lunarhue/forms-e2e-${framework.name}`,
    }));
    const all = frameworks.map((framework) => framework.name);
    const react = all.filter((name) => name.startsWith("react"));
    const solid = all.filter((name) => name.startsWith("solid"));
    const real = (...changed: string[]) => pickFrameworks(changed, workspace, realApps).frameworks;
    expect(react).toEqual(["react16", "react17", "react18", "react19"]);
    expect(real("packages/core/src/index.ts")).toEqual(all);
    expect(real("packages/react/src/rows.ts")).toEqual(react);
    expect(real("packages/solid/src/rows.ts")).toEqual(solid);
    expect(real("e2e/apps/react-shared/src/source-probe.tsx")).toEqual(react);
    expect(real("e2e/apps/react17/src/entry-client.tsx")).toEqual(["react17"]);
    expect(real("packages/core/README.md")).toEqual([]);
  });
});
