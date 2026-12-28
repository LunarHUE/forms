import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, expect, it } from "vitest";

import { comparisonVersions } from "./comparison-versions";

let built: string;
beforeEach(() => {
  built = mkdtempSync(join(tmpdir(), "versions-"));
});
afterEach(() => rmSync(built, { recursive: true, force: true }));

const write = (path: string, data: unknown) => {
  mkdirSync(join(built, path, ".."), { recursive: true });
  writeFileSync(join(built, path), JSON.stringify(data));
};
const list = (comparison: string) => comparisonVersions(comparison, built).map(({ name, version }) => `${name} ${version}`);

it("lists both search files once and leaves out what has no package", () => {
  write("search/sizes.json", [
    { id: "lunarhue", version: "1.0.0" },
    { id: "rhf", version: "2.0.0" },
  ]);
  write("search/server-sizes.json", [
    { id: "readers", version: "1.0.0" },
    { id: "plain", version: "" },
    { id: "rhf", version: "2.0.0" },
  ]);
  expect(list("search")).toEqual(["LunarHUE Forms 1.0.0", "React Hook Form 2.0.0", "LunarHUE native readers 1.0.0"]);
});

it("reads the business app's libraries and tools", () => {
  write("business-app/metrics.json", {
    versions: { react: "19.0.0", "react-dom": "19.0.0", vite: "8.0.0", node: "24.0.0" },
    libraries: [{ id: "tanstack", name: "TanStack Form", version: "3.0.0" }],
  });
  expect(list("business-app")).toEqual(["TanStack Form 3.0.0", "React 19.0.0", "Vite 8.0.0"]);
});

it("is empty without a build or its versions", () => {
  write("login/sizes.json", [{ id: "lunarhue" }]);
  write("business-app/metrics.json", {});
  expect(["login", "business-app", "invoice"].flatMap(list)).toEqual([]);
});
