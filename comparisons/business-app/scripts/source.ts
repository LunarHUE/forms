// Checks what each library's source imports, and records which files pages share.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { parseSync } from "vite";

import { PAGE_IDS, type Library, type PageId, type Project } from "./config.ts";

export interface SourceMetrics {
  /** Files that two or more pages import, directly or through other files. */
  reusable: string[];
  /** Each page module with the helpers that no other page imports. */
  pages: { id: PageId; paths: string[] }[];
  /** Names the source imports from the form library, types included. */
  libraryImports: string[];
  /** Files no page imports. */
  unused: string[];
}

/** An import or re-export, including type-only ones. */
interface Import {
  specifier: string;
  names: string[];
}

function parseImports(path: string, code: string): Import[] {
  const { module, errors } = parseSync(path, code);
  if (errors[0]) throw new Error(path + ": " + errors[0].message);
  return [
    ...module.staticImports.map((item) => ({
      specifier: item.moduleRequest.value,
      names: item.entries.map(({ importName }) => importName.name ?? (importName.kind === "Default" ? "default" : "*")),
    })),
    ...module.staticExports.flatMap((item) =>
      item.entries.flatMap(({ moduleRequest, importName }) =>
        moduleRequest ? [{ specifier: moduleRequest.value, names: [importName.name ?? "*"] }] : [],
      ),
    ),
    ...module.dynamicImports.map(({ moduleRequest }) => {
      const literal = /^(["'`])([^$]*)\1$/.exec(code.slice(moduleRequest.start, moduleRequest.end));
      if (!literal?.[2]) throw new Error(path + " has a dynamic import without a fixed path");
      return { specifier: literal[2], names: ["*"] };
    }),
  ];
}

const isSource = (file: string) => /\.tsx?$/.test(file) && !/\.(test|test-d|spec|d)\.tsx?$/.test(file);

function resolveLocal(from: string, specifier: string): string {
  const path = resolve(dirname(from), specifier.replace(/\?.*$/, ""));
  const found = [
    path,
    path + ".ts",
    path + ".tsx",
    path.replace(/\.js$/, ".ts"),
    path.replace(/\.jsx?$/, ".tsx"),
    join(path, "index.ts"),
    join(path, "index.tsx"),
  ].find((file) => existsSync(file) && statSync(file).isFile());
  if (!found) throw new Error(from + " imports " + specifier + ", which does not exist");
  return found;
}

export function inspectSource(project: Project, library: Library): SourceMetrics {
  const folder = join(project.implementations, library.id);
  const files = new Map<string, Import[]>();
  const importsOf = (path: string) => {
    let imports = files.get(path);
    if (!imports) files.set(path, (imports = parseImports(path, readFileSync(path, "utf8"))));
    return imports;
  };

  /** Files in this library's folder that `path` needs, itself included. */
  const closure = (path: string, seen = new Set<string>()): Set<string> => {
    if (seen.has(path)) return seen;
    seen.add(path);
    for (const { specifier } of importsOf(path)) {
      if (!specifier.startsWith(".")) continue;
      const target = resolveLocal(path, specifier);
      if (target.startsWith(folder + sep)) {
        if (isSource(target)) closure(target, seen);
      } else if (!target.startsWith(project.app + sep)) {
        // The bundle checks can't see this when the import is type-only.
        throw new Error(path + " imports " + specifier + ", which is in neither its own folder nor app/");
      }
    }
    return seen;
  };

  const pageFiles = new Map(PAGE_IDS.map((id) => [join(folder, id + ".tsx"), id]));
  const users = new Map<string, Set<PageId>>();
  for (const [page, id] of pageFiles) {
    for (const path of closure(page)) users.set(path, (users.get(path) ?? new Set()).add(id));
  }

  const name = (path: string) => relative(folder, path).split(sep).join("/");
  const reusable = [...users].filter(([path, ids]) => !pageFiles.has(path) && ids.size > 1).map(([path]) => name(path)).toSorted();
  const pages = [...pageFiles].map(([page, id]) => {
    const helpers = [...users]
      .filter(([path, ids]) => !pageFiles.has(path) && ids.size === 1 && ids.has(id))
      .map(([path]) => name(path))
      .toSorted();
    return { id, paths: [name(page), ...helpers] };
  });
  const names = [...users.keys()].flatMap((path) =>
    importsOf(path).flatMap(({ specifier, names: imported }) => {
      const dependency = specifier.split("/").slice(0, specifier.startsWith("@") ? 2 : 1).join("/");
      return library.packages.test(dependency) ? imported.map((item) => specifier + "#" + item) : [];
    }),
  );
  return {
    reusable,
    pages,
    libraryImports: [...new Set(names)].toSorted(),
    unused: readdirSync(folder, { recursive: true, encoding: "utf8" })
      .map((file) => join(folder, file))
      .filter((path) => isSource(path) && !users.has(path))
      .map(name)
      .toSorted(),
  };
}
