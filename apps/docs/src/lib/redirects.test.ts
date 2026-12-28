import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { docRedirects, MOVED, MOVED_TO_REACT } from "./redirects";

const DOCS_DIR = fileURLToPath(new URL("../content/docs/", import.meta.url));
const isPage = (slug: string) => existsSync(`${DOCS_DIR}${slug}.mdx`);
/** The page's `frameworks`, or undefined when it is in every framework's docs. */
const frameworksOf = (slug: string) => /^frameworks: (.+)$/m.exec(readFileSync(`${DOCS_DIR}${slug}.mdx`, "utf8"))?.[1];

describe("MOVED", () => {
  it.each(Object.entries(MOVED))("%s points at a page that exists", (from, to) => {
    expect(isPage(to)).toBe(true);
    expect(isPage(from)).toBe(false);
    expect(frameworksOf(to)).toBeUndefined();
  });

  it("never points at a slug that moved again", () => {
    for (const to of Object.values(MOVED)) expect(MOVED[to]).toBeUndefined();
  });
});

describe("MOVED_TO_REACT", () => {
  it.each(Object.entries(MOVED_TO_REACT))("%s points at a page that only React has", (from, to) => {
    expect(isPage(to)).toBe(true);
    expect(isPage(from)).toBe(false);
    expect(frameworksOf(to)).toBe("[react]");
  });

  it("shares no old slug with MOVED", () => {
    expect(Object.keys(MOVED_TO_REACT).filter((from) => from in MOVED)).toEqual([]);
  });
});

describe("docRedirects", () => {
  it("redirects the old URL in every framework", () => {
    expect(docRedirects({ "concepts/fields": "basics/fields" }, {})).toEqual({
      "/react/concepts/fields": "/react/basics/fields",
      "/solid/concepts/fields": "/solid/basics/fields",
    });
  });

  it("sends the old comparisons of every framework to the React ones", () => {
    expect(docRedirects({})).toEqual({
      "/react/compared/backoffice": "/react/comparisons/business-app",
      "/react/compared/login": "/react/comparisons/login",
      "/react/compared/profile": "/react/comparisons/account-settings",
      "/react/compared/signup": "/react/comparisons/registration",
      "/solid/compared/backoffice": "/react/comparisons/business-app",
      "/solid/compared/login": "/react/comparisons/login",
      "/solid/compared/profile": "/react/comparisons/account-settings",
      "/solid/compared/signup": "/react/comparisons/registration",
    });
  });
});
