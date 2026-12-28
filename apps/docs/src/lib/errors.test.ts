import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { errorAnchors } from "./errors";

describe("errorAnchors", () => {
  it("lists the anchors in page order, split into package and code", () => {
    const source = [
      "## Core",
      '<a id="core:plugins:name"></a>',
      "### `plugins:name`",
      "## React",
      '<a id="react:context:form"></a>',
    ].join("\n\n");
    expect(errorAnchors(source)).toEqual([
      { id: "core:plugins:name", package: "core", code: "plugins:name" },
      { id: "react:context:form", package: "react", code: "context:form" },
    ]);
  });

  it("rejects an anchor without a package", () => {
    expect(() => errorAnchors('<a id="plugins"></a>')).toThrow('anchor "plugins" has no package');
  });
});

it("gives each React diagnostic exactly one target in the shared reference", () => {
  const errors = readFileSync(new URL("../content/errors.mdx", import.meta.url), "utf8");
  const source = readFileSync(new URL("../../../../packages/react/src/problem.ts", import.meta.url), "utf8");
  const codes = [...source.matchAll(/^\s+"([\w:]+)":/gm)].map((match) => match[1]);
  expect(codes.length).toBeGreaterThan(0);
  const anchors = errorAnchors(errors).filter((entry) => entry.package === "react");
  expect(anchors).toHaveLength(codes.length);
  expect(anchors.map((entry) => entry.code)).toEqual(expect.arrayContaining(codes));
});
