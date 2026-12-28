import { expect, it } from "vitest";

import * as plain from "./get/plain/server";
import * as readers from "./get/readers/server";
import type { Filters } from "./shared/trails";

const none: Filters = { q: "", level: [], maxKm: undefined, dogs: false };

const cases: [query: string, expected: Filters][] = [
  ["", none],
  // What the browser sends for the untouched form.
  ["?q=&maxKm=", none],
  ["?q=lake&level=easy&level=hard&maxKm=12&dogs=on", { q: "lake", level: ["easy", "hard"], maxKm: 12, dogs: true }],
  // Order and duplicates stay as sent.
  ["?level=hard&level=easy&level=hard", { ...none, level: ["hard", "easy", "hard"] }],
  ["?level=&level=unknown", { ...none, level: ["", "unknown"] }],
  // The first of a repeated single value counts.
  ["?q=a&q=b&maxKm=5&maxKm=9", { ...none, q: "a", maxKm: 5 }],
  ["?q=caf%C3%A9+%26+%3Cb%3E%22", { ...none, q: 'café & <b>"' }],
  ["?dogs=false", { ...none, dogs: true }],
  ["?maxKm=0", { ...none, maxKm: 0 }],
  ["?maxKm=%2B7", { ...none, maxKm: 7 }],
  ["?maxKm=-3", { ...none, maxKm: -3 }],
  ["?maxKm=9007199254740991", { ...none, maxKm: 9007199254740991 }],
  ...["9007199254740992", "1.5", "1e3", "0x10", "12km", "+9", "%209", "%0A"].map(
    (value): [string, Filters] => ["?maxKm=" + value, none],
  ),
  ["?other=1&__proto__=x", none],
];

it.each(cases)("both versions read %j the same way", async (query, expected) => {
  const url = "https://trails.example/search" + query;
  const { searchParams } = new URL(url);
  expect(readers.readFilters(searchParams)).toEqual(expected);
  expect(plain.readFilters(searchParams)).toEqual(expected);

  const responses = [readers.GET(new Request(url)), plain.GET(new Request(url))];
  const [ours, theirs] = await Promise.all(responses.map((response) => response.text()));
  expect(ours).toBe(theirs);
  expect(responses.map((response) => response.headers.get("content-type"))).toEqual(
    Array(2).fill("text/html; charset=utf-8"),
  );
});

it("escapes the query and sends no script", async () => {
  const html = await readers.GET(new Request("https://trails.example/?q=%22%3E%3Cscript%3E")).text();
  expect(html).toContain('value="&quot;&gt;&lt;script&gt;"');
  expect(html).not.toContain("<script");
});
