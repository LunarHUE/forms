// Everything metrics.json holds. The blog can import these types.
import { bundle, type Bundle } from "./bundle.ts";
import { PAGE_IDS, type Library, type PageId, type Project } from "./config.ts";
import { COMPRESSION, type Download, type Measurement } from "./measure.ts";
import { inspectSource, type SourceMetrics } from "./source.ts";

export interface BuildMetrics {
  /** The pages in this build, always the first ones of `pageOrder`. */
  pages: PageId[];
  total: Download;
  startup: Download;
  firstVisit: Download;
  css: Download;
}

export interface LibraryMetrics {
  id: string;
  name: string;
  package: string;
  version: string;
  /** The runnable build, relative to metrics.json. */
  preview: string;
  /** Index N has N pages. Index 0 is the same empty shell for every library. */
  builds: BuildMetrics[];
  /** Chunks and direct visits of the last build. */
  full: Pick<Measurement, "pages" | "chunks">;
  source: SourceMetrics;
}

export interface Metrics {
  schemaVersion: 2;
  pageOrder: PageId[];
  versions: Record<string, string>;
  compression: typeof COMPRESSION;
  libraries: LibraryMetrics[];
}

const summarize = (pages: readonly PageId[], { total, startup, firstVisit, css }: Bundle): BuildMetrics => ({
  pages: [...pages],
  total,
  startup,
  firstVisit,
  css,
});

export interface Result {
  metrics: Metrics;
  /** Files to write, by path relative to the output folder. */
  files: Map<string, string | Uint8Array>;
}

export async function measureLibraries(
  project: Project,
  libraries: readonly (Library & { version: string })[],
  versions: Record<string, string>,
): Promise<Result> {
  const files: Result["files"] = new Map();
  // The entry of an empty shell names no library, so one build stands for all.
  const shell = summarize([], await bundle(project, undefined, []));
  const measureLibrary = async (library: Library & { version: string }): Promise<LibraryMetrics> => {
    const source = inspectSource(project, library);
    const builds = [shell];
    let full: Bundle | undefined;
    for (let count = 1; count <= PAGE_IDS.length; count += 1) {
      const pages = PAGE_IDS.slice(0, count);
      full = await bundle(project, library, pages);
      builds.push(summarize(pages, full));
    }
    if (!full) throw new Error("There are no pages to build");
    for (const [name, content] of full.output) files.set(library.id + "/" + name, content);
    return {
      id: library.id,
      name: library.name,
      package: library.package,
      version: library.version,
      preview: library.id + "/index.html",
      builds,
      full: { pages: full.pages, chunks: full.chunks },
      source,
    };
  };
  const metrics: Metrics = {
    schemaVersion: 2,
    pageOrder: [...PAGE_IDS],
    versions,
    compression: COMPRESSION,
    libraries: await Promise.all(libraries.map(measureLibrary)),
  };
  files.set("metrics.json", JSON.stringify(metrics, null, 2) + "\n");
  return { metrics, files };
}
