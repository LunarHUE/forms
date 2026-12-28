// The small app the tests build.
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterEach } from "vitest";

import { LIBRARIES, PAGE_IDS, type Library, type Project } from "./config.ts";

export function library(id: string): Library {
  const found = LIBRARIES.find((item) => item.id === id);
  if (!found) throw new Error("No library " + id);
  return found;
}
export const rhf = library("rhf");
export const tanstack = library("tanstack");

const folders: string[] = [];
afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

/** A small app with both npm libraries. `extra` adds files or replaces them. */
export function createProject(extra: Record<string, string> = {}): Project {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "business-app-")));
  folders.push(root);
  symlinkSync(resolve(import.meta.dirname, "../../node_modules"), join(root, "node_modules"));
  const files: Record<string, string> = {
    "app/styles.css": "body { margin: 0 }",
    "app/schema.ts": 'import { object, string } from "valibot"; export const schema = object({ name: string() });',
    "app/App.tsx": `import { createElement, Suspense } from "react";
      export default function App({ pages }) {
        const Page = pages[location.hash.slice(1) || "login"];
        return <Suspense fallback="Loading">{Page ? createElement(Page) : "shell-marker"}</Suspense>;
      }`,
    "implementations/rhf/field.tsx":
      'import { useForm } from "react-hook-form"; export function Field({ name }) { return <input {...useForm().register(name)} />; }',
    "implementations/tanstack/field.tsx":
      'import { useForm } from "@tanstack/react-form"; export function Field({ name }) { useForm({}); return <input name={name} />; }',
  };
  for (const id of ["rhf", "tanstack"]) {
    for (const page of PAGE_IDS) {
      files[`implementations/${id}/${page}.tsx`] = `import { Field } from "./field";
        import { schema } from "../../app/schema";
        export default function Page() { return <form title={schema.type}><Field name="${id}-${page}-marker" /></form>; }`;
    }
  }
  for (const [name, content] of Object.entries({ ...files, ...extra })) {
    const path = join(root, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content);
  }
  return { app: join(root, "app"), implementations: join(root, "implementations") };
}
