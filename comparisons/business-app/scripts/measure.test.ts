import { gzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";

import type { Project } from "./config.ts";
import { library, rhf } from "./fixture.ts";
import { checkModules, measureChunks, packageOf, type Chunk } from "./measure.ts";

const project: Project = { app: "/x/app", implementations: "/x/implementations" };
const bytes = (names: string[]) => names.reduce((total, name) => total + name.length * 20, 0);
const check = (path: string) => () => checkModules([path], project, library("lunarhue"), ["login"]);

const chunk = (fileName: string, rest: Partial<Chunk> = {}): Chunk => ({
  fileName,
  code: fileName.repeat(20),
  isEntry: false,
  isDynamicEntry: false,
  facadeModuleId: null,
  imports: [],
  dynamicImports: [],
  moduleIds: [],
  ...rest,
});

describe("measureChunks", () => {
  const page = (id: string, imports: string[]) =>
    chunk(id + ".js", { isDynamicEntry: true, facadeModuleId: `/x/implementations/rhf/${id}.tsx`, imports });
  const output = [
    chunk("index.js", { isEntry: true, imports: ["react.js"], dynamicImports: ["login.js", "account.js"] }),
    chunk("react.js"),
    // shared.js and form.js import each other, and shared.js imports a chunk the entry has loaded.
    chunk("shared.js", { imports: ["react.js", "form.js"] }),
    chunk("form.js", { imports: ["shared.js"] }),
    page("login", ["shared.js"]),
    page("account", ["shared.js", "react.js"]),
  ];

  it("counts every chunk once and follows only static imports for a visit", () => {
    const result = measureChunks(output, project, rhf, ["login", "account"]);
    expect(result.total).toMatchObject({ files: 6, minified: bytes(output.map((item) => item.fileName)) });
    expect(result.total.gzip).toBe(output.reduce((total, item) => total + gzipSync(item.code).length, 0));
    expect(result.startup).toMatchObject({ files: 2, minified: bytes(["index.js", "react.js"]) });
    const visit = ["index.js", "react.js", "login.js", "shared.js", "form.js"];
    expect(result.firstVisit).toMatchObject({ files: 5, minified: bytes(visit) });
    expect(result.chunks.map((item) => item.kind)).toEqual(["entry", "shared", "shared", "shared", "page", "page"]);
  });

  it("refuses missing, unreachable and eagerly loaded chunks", () => {
    expect(() => measureChunks(output.slice(0, 5), project, rhf, ["login"])).toThrow("did not emit");
    expect(() => measureChunks([...output, chunk("orphan.js")], project, rhf, ["login"])).toThrow("Nothing loads orphan.js");
    const eager = [chunk("index.js", { isEntry: true, imports: ["login.js"] }), page("login", [])];
    expect(() => measureChunks(eager, project, rhf, ["login"])).toThrow("not in a lazy chunk");
  });
});

describe("checkModules", () => {
  it("reads package names from nested node_modules and the workspace", () => {
    expect(packageOf("/r/node_modules/.bun/a@1/node_modules/@tanstack/form-core/dist/i.js")).toBe("@tanstack/form-core");
    expect(packageOf("/r/packages/core/dist/esm/index.js")).toBe("@lunarhue/forms-core");
    expect(packageOf("/r/app/App.tsx")).toBeUndefined();
  });

  it("requires built LunarHUE files", () => {
    expect(check("/r/packages/react/dist/esm/index.js")).not.toThrow();
    expect(check("/r/packages/react/src/index.ts")).toThrow("Expected built LunarHUE files");
  });
});
