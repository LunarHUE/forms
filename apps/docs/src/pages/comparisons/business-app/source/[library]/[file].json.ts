import { readFileSync } from "node:fs";
import { extname, resolve } from "node:path";

import type { APIRoute, GetStaticPaths } from "astro";

import { IMPLEMENTATIONS, indexSources } from "@/components/daybook-viewer/sources";
import { highlight } from "@/lib/highlight";
import { textResponse } from "@/lib/responses";

/** One highlighted Daybook file. The viewer fetches it when the reader opens it (`sourceUrl`). */
export const getStaticPaths = (() =>
  Object.entries(indexSources(IMPLEMENTATIONS)).flatMap(([library, screens]) =>
    [...new Set(Object.values(screens).flat())].map((file) => ({ params: { library, file } })),
  )) satisfies GetStaticPaths;

export const GET: APIRoute = async ({ params }) => {
  const { library = "", file = "" } = params;
  const code = readFileSync(resolve(IMPLEMENTATIONS, library, file), "utf8");
  return textResponse(JSON.stringify({ html: await highlight(code, extname(file).slice(1)) }), "application/json");
};
