import { renderPage } from "../../shared/page";

/** Blank, malformed and unsafe integers all mean no limit. */
function readInteger(value: string | null): number | undefined {
  if (value === null || !/^[+-]?\d+$/.test(value)) return undefined;
  const number = Number(value);
  return Number.isSafeInteger(number) ? number : undefined;
}

export function readFilters(params: URLSearchParams) {
  return {
    q: params.get("q") ?? "",
    level: params.getAll("level"),
    maxKm: readInteger(params.get("maxKm")),
    dogs: params.has("dogs"),
  };
}

export function GET(request: Request): Response {
  const filters = readFilters(new URL(request.url).searchParams);
  return new Response(renderPage(filters), {
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}
