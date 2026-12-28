// Bundles the app with one library's first pages, or with none.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { build, type Rolldown } from "vite";

import type { Library, PageId, Project } from "./config.ts";
import { checkModules, measure, measureChunks, sum, type Download, type Measurement } from "./measure.ts";

export interface Bundle extends Measurement {
  css: Download;
  /** The runnable build, by path relative to its index.html. */
  output: Map<string, string | Uint8Array>;
}

const ENTRY = "virtual:business-app";

/** The code a build starts from. Only the pages it includes appear in it. */
export function entryCode(project: Project, library: Library | undefined, pages: readonly PageId[]): string {
  const styles = join(project.app, "styles.css");
  return [
    'import { createElement, lazy } from "react";',
    'import { createRoot } from "react-dom/client";',
    ...(existsSync(styles) ? ["import " + JSON.stringify(styles) + ";"] : []),
    "import App from " + JSON.stringify(join(project.app, "App.tsx")) + ";",
    "const pages = {",
    ...pages.map((page) => {
      if (!library) throw new Error("A build with pages needs a library");
      const path = join(project.implementations, library.id, page + ".tsx");
      return "  " + JSON.stringify(page) + ": lazy(() => import(" + JSON.stringify(path) + ")),";
    }),
    "};",
    'createRoot(document.getElementById("root")).render(createElement(App, { pages }));',
  ].join("\n");
}

function html(title: string, scripts: readonly string[], styles: readonly string[]) {
  const [entry, ...imports] = scripts;
  return [
    "<!doctype html>",
    '<html lang="en">',
    "  <head>",
    '    <meta charset="utf-8">',
    '    <meta name="viewport" content="width=device-width, initial-scale=1">',
    '    <meta name="robots" content="noindex">',
    "    <title>" + title + "</title>",
    ...styles.map((file) => '    <link rel="stylesheet" href="./' + file + '">'),
    ...imports.map((file) => '    <link rel="modulepreload" href="./' + file + '">'),
    '    <script type="module" src="./' + entry + '"></script>',
    "  </head>",
    '  <body><div id="root"></div></body>',
    "</html>",
    "",
  ].join("\n");
}

export async function bundle(
  project: Project,
  library: Library | undefined,
  pages: readonly PageId[],
): Promise<Bundle> {
  // Vite keeps an inherited NODE_ENV, which would bundle React's development build.
  process.env["NODE_ENV"] = "production";
  let moduleIds: string[] = [];
  const result = await build({
    configFile: false,
    envDir: false,
    root: project.app,
    base: "./",
    mode: "production",
    publicDir: false,
    logLevel: "warn",
    resolve: { dedupe: ["react", "react-dom"] },
    oxc: { jsx: { runtime: "automatic", development: false } },
    plugins: [
      {
        name: "business-app",
        resolveId: (id) => (id === ENTRY ? "\0" + ENTRY : null),
        load: (id) => (id === "\0" + ENTRY ? entryCode(project, library, pages) : null),
        generateBundle() {
          moduleIds = [...this.getModuleIds()];
        },
      },
    ],
    build: {
      write: false,
      target: "es2020",
      minify: true,
      sourcemap: false,
      // One stylesheet, so CSS never moves between chunks as pages are added.
      cssCodeSplit: false,
      assetsInlineLimit: 0,
      reportCompressedSize: false,
      rolldownOptions: {
        input: { index: ENTRY },
        // Packages mark client modules for servers. A browser build has no use for it.
        onLog(level, log, handler) {
          if (log.code !== "MODULE_LEVEL_DIRECTIVE") handler(level, log);
        },
        output: {
          format: "es",
          entryFileNames: "assets/[name]-[hash].js",
          chunkFileNames: "assets/[name]-[hash].js",
          assetFileNames: "assets/[name]-[hash][extname]",
        },
      },
    },
  });
  if (Array.isArray(result) || !("output" in result)) throw new Error("Expected one build");

  checkModules(moduleIds, project, library, pages);
  const chunks = result.output.filter((item): item is Rolldown.OutputChunk => item.type === "chunk");
  const development = chunks.flatMap((chunk) => chunk.moduleIds).find((id) => /\/cjs\/react[^/]*\.development\.js$/.test(id));
  if (development) throw new Error("The build includes development React: " + development);
  const measurement = measureChunks(chunks, project, library, pages);

  const assets = result.output.filter((item) => item.type === "asset");
  const styles = assets.filter((asset) => asset.fileName.endsWith(".css"));
  const script = assets.find((asset) => /\.[cm]?js$/.test(asset.fileName));
  if (script) throw new Error(script.fileName + " is JavaScript outside the measured chunks");
  const output = new Map<string, string | Uint8Array>(
    result.output.map((file) => [file.fileName, file.type === "chunk" ? file.code : file.source]),
  );
  const entry = chunks.find((chunk) => chunk.isEntry);
  if (!entry) throw new Error("The build has no entry chunk");
  output.set(
    "index.html",
    html(
      "Business app" + (library ? " with " + library.name : ""),
      [entry.fileName, ...entry.imports],
      styles.map((asset) => asset.fileName),
    ),
  );
  return { ...measurement, css: sum(styles.map((asset) => measure(asset.source))), output };
}
