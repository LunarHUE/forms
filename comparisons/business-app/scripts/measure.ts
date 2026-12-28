// Sizes of a finished build, and the checks that it holds only what it should.
import { join, sep } from "node:path";
import { brotliCompressSync, constants, gzipSync } from "node:zlib";

import { LIBRARIES, PAGE_IDS, type Library, type PageId, type Project } from "./config.ts";

export interface Size {
  minified: number;
  gzip: number;
  brotli: number;
}

/** Files that load together. Each file is compressed on its own, then summed. */
export interface Download extends Size {
  files: number;
}

/** The parts of a Rolldown output chunk that the measurements read. */
export interface Chunk {
  readonly fileName: string;
  readonly code: string;
  readonly isEntry: boolean;
  readonly isDynamicEntry: boolean;
  readonly facadeModuleId: string | null;
  readonly imports: readonly string[];
  readonly dynamicImports: readonly string[];
  readonly moduleIds: readonly string[];
}

export const COMPRESSION = { gzipLevel: 6, brotliQuality: 11 } as const;

export function measure(content: string | Uint8Array): Size {
  const bytes = Buffer.from(content);
  return {
    minified: bytes.length,
    gzip: gzipSync(bytes, { level: COMPRESSION.gzipLevel }).length,
    brotli: brotliCompressSync(bytes, {
      params: { [constants.BROTLI_PARAM_QUALITY]: COMPRESSION.brotliQuality },
    }).length,
  };
}

export function sum(sizes: Iterable<Size>): Download {
  const total: Download = { files: 0, minified: 0, gzip: 0, brotli: 0 };
  for (const size of sizes) {
    total.files += 1;
    total.minified += size.minified;
    total.gzip += size.gzip;
    total.brotli += size.brotli;
  }
  return total;
}

/** `starts` and every chunk they import statically, each once. */
export function staticClosure(chunks: ReadonlyMap<string, Chunk>, starts: readonly string[]): Set<string> {
  const seen = new Set<string>();
  const queue = [...starts];
  for (let name = queue.pop(); name !== undefined; name = queue.pop()) {
    if (seen.has(name)) continue;
    const chunk = chunks.get(name);
    if (!chunk) throw new Error("The build imports " + name + ", which it did not emit");
    seen.add(name);
    queue.push(...chunk.imports);
  }
  return seen;
}

export interface PageDownload {
  id: PageId;
  file: string;
  /** The page chunk alone. */
  chunk: Size;
  /** What a browser downloads when it opens this page first, app shell included. */
  directVisit: Download;
}

export interface Measurement {
  /** Every emitted JavaScript file, each once. */
  total: Download;
  /** The entry chunk and its static imports. */
  startup: Download;
  /** Startup plus the login page and its static imports. Equals startup without pages. */
  firstVisit: Download;
  pages: PageDownload[];
  chunks: (Size & {
    file: string;
    kind: "entry" | "page" | "shared";
    page?: PageId;
    imports: string[];
    dynamicImports: string[];
  })[];
}

const pageFile = (project: Project, library: Library, page: PageId) =>
  join(project.implementations, library.id, page + ".tsx");

export function measureChunks(
  output: readonly Chunk[],
  project: Project,
  library: Library | undefined,
  pages: readonly PageId[],
): Measurement {
  const chunks = new Map(output.map((chunk) => [chunk.fileName, chunk]));
  if (chunks.size !== output.length) throw new Error("The build emitted two chunks with one name");
  const entries = output.filter((chunk) => chunk.isEntry);
  const [entry] = entries;
  if (!entry || entries.length !== 1) throw new Error("Expected one entry chunk, got " + entries.length);

  // A chunk nothing loads would count toward the total for no reason.
  const reachable = new Set<string>();
  const queue = [entry.fileName];
  for (let name = queue.pop(); name !== undefined; name = queue.pop()) {
    if (reachable.has(name)) continue;
    const chunk = chunks.get(name);
    if (!chunk) throw new Error("The build imports " + name + ", which it did not emit");
    reachable.add(name);
    queue.push(...chunk.imports, ...chunk.dynamicImports);
  }
  const orphan = output.find((chunk) => !reachable.has(chunk.fileName));
  if (orphan) throw new Error("Nothing loads " + orphan.fileName);

  const sizes = new Map(output.map((chunk) => [chunk.fileName, measure(chunk.code)]));
  const sizeOf = (name: string) => {
    const size = sizes.get(name);
    if (!size) throw new Error("No size for " + name);
    return size;
  };
  const download = (starts: readonly string[]) => sum([...staticClosure(chunks, starts)].map(sizeOf));

  const startupFiles = staticClosure(chunks, [entry.fileName]);
  const pageOf = new Map<string, PageId>();
  const pageDownloads = pages.map((id): PageDownload => {
    if (!library) throw new Error("A build with pages needs a library");
    const path = pageFile(project, library, id);
    const chunk = output.find((item) => item.isDynamicEntry && item.facadeModuleId === path);
    if (!chunk || startupFiles.has(chunk.fileName)) {
      throw new Error(library.id + "/" + id + " is not in a lazy chunk of its own");
    }
    pageOf.set(chunk.fileName, id);
    return {
      id,
      file: chunk.fileName,
      chunk: sizeOf(chunk.fileName),
      directVisit: download([entry.fileName, chunk.fileName]),
    };
  });

  const startup = download([entry.fileName]);
  return {
    total: sum(sizes.values()),
    startup,
    firstVisit: pageDownloads.find((page) => page.id === "login")?.directVisit ?? startup,
    pages: pageDownloads,
    chunks: output.map((chunk) => {
      const page = pageOf.get(chunk.fileName);
      return {
        file: chunk.fileName,
        kind: chunk.isEntry ? "entry" : page ? "page" : "shared",
        ...(page ? { page } : {}),
        ...sizeOf(chunk.fileName),
        imports: [...chunk.imports],
        dynamicImports: [...chunk.dynamicImports],
      };
    }),
  };
}

/** The npm package a bundled module belongs to, or undefined for local files. */
export function packageOf(id: string): string | undefined {
  const workspace = /\/packages\/(core|react|solid)\//.exec(id);
  if (workspace && !id.includes("/node_modules/")) return "@lunarhue/forms-" + workspace[1];
  const path = id.split("/node_modules/").at(-1);
  if (path === undefined || path === id) return undefined;
  const [scope = "", name = ""] = path.split("/");
  return scope.startsWith("@") ? scope + "/" + name : scope;
}

/**
 * Throws when a build loaded a module it should not have. `moduleIds` is the
 * whole module graph, so an import that tree shaking removed still counts.
 */
export function checkModules(
  moduleIds: readonly string[],
  project: Project,
  library: Library | undefined,
  pages: readonly PageId[],
  libraries: readonly Library[] = LIBRARIES,
): void {
  const name = library ? library.id + " with " + pages.length + " pages" : "The empty shell";
  const own = library && join(project.implementations, library.id) + sep;
  const excluded = new Map(
    library
      ? PAGE_IDS.filter((page) => !pages.includes(page)).map((page) => [pageFile(project, library, page), page])
      : [],
  );
  let usesLibrary = false;

  for (const id of moduleIds) {
    const path = id.replace(/^\0/, "").replace(/\?.*$/, "");
    if (path.startsWith(project.implementations + sep) && !(own && path.startsWith(own))) {
      throw new Error(name + " loads another implementation: " + path);
    }
    const page = excluded.get(path);
    if (page) throw new Error(name + " loads the page " + page + ", which it should not include");

    const dependency = packageOf(path);
    if (dependency === undefined) continue;
    if (library?.packages.test(dependency)) {
      usesLibrary = true;
      if (dependency.startsWith("@lunarhue/") && !path.includes("/node_modules/") && !path.includes("/dist/esm/")) {
        throw new Error("Expected built LunarHUE files, got " + path);
      }
      continue;
    }
    const other = libraries.find((item) => item !== library && item.packages.test(dependency));
    if (other) throw new Error(name + " loads " + dependency + ", which belongs to " + other.name);
  }
  if (library && pages.length > 0 && !usesLibrary) throw new Error(name + " never loads " + library.package);
}
