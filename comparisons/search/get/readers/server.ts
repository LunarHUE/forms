import { checkbox, integer, multiple, parseForm, text } from "@lunarhue/forms-core/native";
import { renderPage } from "../../shared/page";

export const readFilters = parseForm({
  q: text(),
  level: multiple(),
  maxKm: integer(),
  dogs: checkbox(),
});

export function GET(request: Request): Response {
  const filters = readFilters(new URL(request.url).searchParams);
  return new Response(renderPage(filters), {
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}
