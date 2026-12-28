// Builds one standalone page per form library and measures the JavaScript each
// needs. Each apps/docs/public/comparisons/{scenario} is generated here and
// replaced whole. Name scenarios as arguments to build only those.
import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { findPackageJSON } from "node:module";
import { dirname, join, resolve, sep } from "node:path";
import { brotliCompressSync, gzipSync } from "node:zlib";
import { createElement, type ComponentType } from "react";
import { renderToString } from "react-dom/server";
import { build, createServer, esmExternalRequirePlugin, type Rolldown } from "vite";

import { hasGetForm, SCENARIOS, type Scenario } from "../scenarios.ts";

interface Size {
  minified: number;
  gzip: number;
  brotli: number;
}

interface Library {
  id: string;
  name: string;
  package?: string;
  /** Imports left out of the app size. */
  forms?: RegExp;
}

// Vite keeps an inherited NODE_ENV, which would bundle React's development build.
process.env["NODE_ENV"] = "production";

const root = resolve(import.meta.dirname, "..");
const repo = resolve(root, "..");
const destination = join(repo, "apps/docs/public/comparisons");
const react = /^react(-dom)?(\/|$)/;
/** The page that both GET servers render. */
const sharedPage = /^\.\.\/\.\.\/shared\/page$/;

const libraries: Library[] = [
  {
    id: "lunarhue",
    name: "LunarHUE Forms",
    package: "@lunarhue/forms-react",
    forms: /^@lunarhue\/forms-(react|core)(\/|$)/,
  },
  { id: "tanstack", name: "TanStack Form", package: "@tanstack/react-form", forms: /^@tanstack\/react-form(\/|$)/ },
  { id: "rhf", name: "React Hook Form", package: "react-hook-form", forms: /^react-hook-form(\/|$)/ },
  { id: "formisch", name: "Formisch", package: "@formisch/react", forms: /^(@formisch\/react|valibot)(\/|$)/ },
  { id: "native", name: "Native HTML + JS" },
];

/** The two server.ts files behind a GET form. */
const getLibraries: Library[] = [
  {
    id: "readers",
    name: "LunarHUE native readers",
    package: "@lunarhue/forms-core",
    forms: /^@lunarhue\/forms-core(\/|$)/,
  },
  { id: "plain", name: "Plain GET" },
];

const isGet = (library: Library) => getLibraries.includes(library);

const isScenario = (value: string): value is Scenario => Object.hasOwn(SCENARIOS, value);

function selectScenarios(names: string[]): Scenario[] {
  const unknown = names.find((name) => !isScenario(name));
  if (unknown !== undefined) {
    throw new Error("Unknown scenario " + unknown + ". Use " + Object.keys(SCENARIOS).join(", ") + ".");
  }
  return (names.length > 0 ? names : Object.keys(SCENARIOS)).filter(isScenario);
}

const hasVersion = (value: unknown): value is { version: string } =>
  typeof value === "object" && value !== null && "version" in value && typeof value.version === "string";

function readVersion(library: Library): string {
  if (!library.package) return "";
  const path = findPackageJSON(library.package, import.meta.url);
  if (!path) throw new Error(library.package + " is not installed");
  const manifest: unknown = JSON.parse(readFileSync(path, "utf8"));
  if (!hasVersion(manifest)) throw new Error(path + " has no version");
  const { version } = manifest;
  // The 0.3 branch keeps its 0.2 manifests until release.
  return library.package?.startsWith("@lunarhue/") && version.startsWith("0.2.") ? "0.3 preview" : version;
}

/** Stops when the built packages are missing or older than their source. */
function checkDist() {
  for (const name of ["core", "react"]) {
    const folder = join(repo, "packages", name);
    const built = statSync(join(folder, "dist/esm/index.js"), { throwIfNoEntry: false })?.mtimeMs ?? 0;
    const stale = readdirSync(join(folder, "src"), { recursive: true, encoding: "utf8" }).find(
      (file) =>
        /\.tsx?$/.test(file) &&
        !/\.(test|test-d|bench)\.tsx?$|(^|\/)(__tests__|fixtures|bench)\//.test(file) &&
        statSync(join(folder, "src", file)).mtimeMs > built,
    );
    if (stale) {
      throw new Error("packages/" + name + "/dist is older than src/" + stale + ". Run `bun run build` in the repo root.");
    }
  }
}

/** The code a build starts from. `server` holds only a server.ts, without the preview around it. */
function entryCode(scenario: Scenario, library: Library, server: boolean) {
  const folder = join(root, scenario);
  const css = "import " + JSON.stringify(join(folder, "shared/styles.css")) + ";";
  if (isGet(library)) {
    const path = JSON.stringify(join(folder, "get", library.id, "server.ts"));
    if (server) return "export { GET } from " + path + ";";
    return [
      css,
      "import { GET } from " + path + ";",
      "import { preview } from " + JSON.stringify(join(folder, "shared/preview.ts")) + ";",
      "void preview(GET);",
    ].join("\n");
  }
  if (library.id === "native") return css + "import " + JSON.stringify(join(folder, "native/app.js")) + ";";
  return [
    css,
    'import { createElement } from "react";',
    'import { createRoot } from "react-dom/client";',
    "import App from " + JSON.stringify(join(folder, "react", library.id, "App.tsx")) + ";",
    'createRoot(document.getElementById("root")).render(createElement(App));',
  ].join("\n");
}

async function bundle(scenario: Scenario, library: Library, format: "es" | "iife", external: RegExp[]) {
  const entry = "virtual:comparison-entry";
  const output = await build({
    configFile: false,
    root,
    base: "./",
    mode: "production",
    publicDir: false,
    logLevel: "warn",
    resolve: { dedupe: ["react", "react-dom"] },
    plugins: [
      {
        name: "comparison-entry",
        resolveId: (id) => (id === entry ? "\0" + entry : null),
        load: (id) => (id === "\0" + entry ? entryCode(scenario, library, format === "es") : null),
      },
      // Turns require("react") inside CommonJS dependencies into an import.
      ...(external.length > 0 ? [esmExternalRequirePlugin({ external })] : []),
    ],
    build: {
      write: false,
      target: "es2020",
      minify: true,
      // Keeps the CSS in its own file. Vite injects it from JavaScript in IIFE builds otherwise.
      cssCodeSplit: false,
      assetsInlineLimit: 0,
      rolldownOptions: {
        input: { index: entry },
        // Keeps the exported GET when a server.ts is built on its own.
        preserveEntrySignatures: "strict",
        output: {
          format,
          entryFileNames: "assets/[name]-[hash].js",
          assetFileNames: "assets/[name]-[hash][extname]",
        },
      },
    },
  });
  if (Array.isArray(output) || !("output" in output)) throw new Error("Expected one build for " + scenario + "/" + library.id);
  const chunks = output.output.filter((item) => item.type === "chunk");
  const [chunk] = chunks;
  if (!chunk || chunks.length !== 1) throw new Error("Expected one script for " + scenario + "/" + library.id);
  const source = chunk.moduleIds.find((id) => id.startsWith(join(repo, "packages") + sep) && !id.includes("/dist/esm/"));
  if (source) throw new Error("Expected built LunarHUE files, got " + source);
  return { chunk, files: output.output };
}

function measure({ code }: Rolldown.OutputChunk): Size {
  return { minified: Buffer.byteLength(code), gzip: gzipSync(code).length, brotli: brotliCompressSync(code).length };
}

const isComponent = (value: unknown): value is ComponentType => typeof value === "function";

/**
 * Each React version's first render as HTML. A search depends on its URL, so
 * those pages start empty.
 */
async function renderForms(scenario: Scenario): Promise<Map<string, string>> {
  const forms = new Map<string, string>();
  if (hasGetForm(scenario)) return forms;
  const server = await createServer({
    configFile: false,
    root,
    mode: "production",
    logLevel: "warn",
    appType: "custom",
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  });
  try {
    for (const { id, package: name } of libraries) {
      if (!name) continue;
      const module = await server.ssrLoadModule(join(root, scenario, "react", id, "App.tsx"));
      const app: unknown = module["default"];
      if (!isComponent(app)) throw new Error(scenario + "/" + id + " has no component as its default export");
      forms.set(id, renderToString(createElement(app)));
    }
  } finally {
    await server.close();
  }
  return forms;
}

function page(scenario: Scenario, library: Library, script: string, styles: string[], form = "") {
  // A classic script also runs from file:// and in a sandboxed iframe, where
  // module scripts fail the browser's origin check.
  return [
    "<!doctype html>",
    '<html lang="en">',
    "  <head>",
    '    <meta charset="utf-8">',
    '    <meta name="viewport" content="width=device-width, initial-scale=1">',
    '    <meta name="robots" content="noindex">',
    "    <title>" + SCENARIOS[scenario] + " with " + library.name + "</title>",
    ...styles.map((file) => '    <link rel="stylesheet" href="./' + file + '">'),
    '    <script defer src="./' + script + '"></script>',
    "  </head>",
    // The form shows before the script has loaded. The script replaces it, so
    // until then it is inert and nothing typed can get lost.
    '  <body><div id="root">' + (form && "<div inert>" + form + "</div>") + "</div></body>",
    "</html>",
    "",
  ].join("\n");
}

/** Bundles without `shared`, with and without the form library. */
async function bundleParts(scenario: Scenario, library: Library, shared: RegExp) {
  const name = scenario + "/" + library.id;
  const pattern = library.forms;
  const forms = await bundle(scenario, library, "es", [shared]);
  const app = pattern ? await bundle(scenario, library, "es", [shared, pattern]) : forms;
  if (pattern && !app.chunk.imports.some((id) => pattern.test(id))) {
    throw new Error(name + " does not import " + library.package);
  }
  if (forms.chunk.imports.some((id) => !shared.test(id))) throw new Error("Unexpected external import in " + name);
  return { app, forms };
}

async function buildScenario(scenario: Scenario) {
  const files = new Map<string, string | Uint8Array>();
  const rendered = await renderForms(scenario);
  const addPage = async (library: Library) => {
    const { chunk, files: built } = await bundle(scenario, library, "iife", []);
    const name = scenario + "/" + library.id;
    if (chunk.imports.length > 0) throw new Error("Unexpected external import in " + name);
    for (const file of built) {
      files.set(join(library.id, file.fileName), file.type === "chunk" ? file.code : file.source);
    }
    const styles = built.map((file) => file.fileName).filter((file) => file.endsWith(".css"));
    if (styles.length === 0) throw new Error("Missing styles for " + name);
    files.set(join(library.id, "index.html"), page(scenario, library, chunk.fileName, styles, rendered.get(library.id)));
    return chunk;
  };

  // What a browser downloads.
  const sizes: { id: string; version: string; app: Size; forms: Size; total: Size }[] = [];
  const hasGet = hasGetForm(scenario);
  for (const library of libraries) {
    // The plain GET form takes the place of a native client version.
    if (hasGet && library.id === "native") continue;
    const complete = await addPage(library);
    const { app, forms } = library.forms
      ? await bundleParts(scenario, library, react)
      : { app: { chunk: complete }, forms: { chunk: complete } };
    const row = {
      id: library.id,
      version: readVersion(library),
      app: measure(app.chunk),
      forms: measure(forms.chunk),
      total: measure(complete),
    };
    sizes.push(row);
    console.log(scenario + "/" + library.id, row.version, { app: row.app, forms: row.forms, total: row.total });
  }
  files.set("sizes.json", JSON.stringify(sizes, null, 2) + "\n");
  if (!hasGet) return files;

  // What a server runs. `preview` is the docs' stand-in for that server.
  const serverSizes: { id: string; version: string; server: Size; readers: Size; preview: Size }[] = [];
  for (const library of getLibraries) {
    const preview = await addPage(library);
    const { app, forms } = await bundleParts(scenario, library, sharedPage);
    if (!forms.chunk.imports.some((id) => sharedPage.test(id))) {
      throw new Error("The server size of " + library.id + " includes the shared page");
    }
    const row = {
      id: library.id,
      version: readVersion(library),
      server: measure(app.chunk),
      readers: measure(forms.chunk),
      preview: measure(preview),
    };
    serverSizes.push(row);
    console.log(scenario + "/" + library.id, row.version, { server: row.server, readers: row.readers, preview: row.preview });
  }
  files.set("server-sizes.json", JSON.stringify(serverSizes, null, 2) + "\n");
  return files;
}

const scenarios = selectScenarios(process.argv.slice(2));
checkDist();

const outputs = new Map<Scenario, Map<string, string | Uint8Array>>();
for (const scenario of scenarios) outputs.set(scenario, await buildScenario(scenario));

// Every build succeeded, so the previous output can go.
for (const [scenario, files] of outputs) {
  const folder = join(destination, scenario);
  rmSync(folder, { recursive: true, force: true });
  for (const [name, content] of files) {
    const path = join(folder, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content);
  }
}
