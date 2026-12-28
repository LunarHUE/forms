import { readFile } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

import type { AstroIntegration } from "astro";
import type { Connect } from "vite";

const TYPES: Record<string, string> = {
  ".css": "text/css;charset=utf-8",
  ".html": "text/html;charset=utf-8",
  ".js": "text/javascript;charset=utf-8",
  ".json": "application/json;charset=utf-8",
};

/** Answers with the file in `folder` as it is now, or passes the request on. */
export function serveFolder(folder: string): Connect.NextHandleFunction {
  return async (request, response, next) => {
    if (request.method !== "GET" && request.method !== "HEAD") return next();
    try {
      const { pathname } = new URL(request.url ?? "/", "http://localhost");
      const path = resolve(folder, "." + decodeURIComponent(pathname));
      const type = TYPES[extname(path)];
      if (!path.startsWith(folder + sep) || !type) return next();
      const content = await readFile(path);
      response.setHeader("Content-Type", type);
      response.setHeader("Content-Length", content.length);
      response.setHeader("Cache-Control", "no-store");
      response.end(request.method === "HEAD" ? undefined : content);
    } catch {
      // Missing file or malformed URL. Astro answers with its 404.
      next();
    }
  };
}

/**
 * Serves `public/comparisons` from disk in `astro dev`.
 *
 * Vite lists the public files at startup and updates the list from file
 * events. `bun run comparisons:build` replaces whole folders, and Vite then
 * misses some of the new files and answers 404 until it restarts. The built
 * site copies `public` as usual.
 */
export function comparisonPreviews(): AstroIntegration {
  let folder: string;
  return {
    name: "forms:comparison-previews",
    hooks: {
      "astro:config:setup": ({ config }) => {
        folder = resolve(fileURLToPath(config.publicDir), "comparisons");
      },
      "astro:server:setup": ({ server }) => {
        server.middlewares.use("/comparisons", serveFolder(folder));
      },
    },
  };
}
