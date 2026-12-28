import { extname } from "node:path";

import type { APIRoute, GetStaticPaths } from "astro";

import { SCENARIOS, type Scenario } from "../../../../../../../comparisons/scenarios";
import { readSource, sourceFiles } from "@/components/comparisons/files";
import { highlight } from "@/lib/highlight";
import { textResponse } from "@/lib/responses";

/** One highlighted source file. The viewer fetches it when the reader opens it (`sourceUrl`). */
export const getStaticPaths = (() =>
  (Object.keys(SCENARIOS) as Scenario[]).flatMap((scenario) =>
    sourceFiles(scenario).map((file) => ({ params: { scenario, file } })),
  )) satisfies GetStaticPaths;

export const GET: APIRoute = async ({ params }) => {
  const { scenario = "", file = "" } = params;
  const html = await highlight(readSource(scenario, file).trimEnd(), extname(file).slice(1));
  return textResponse(JSON.stringify({ html }), "application/json");
};
