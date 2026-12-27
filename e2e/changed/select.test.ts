import { describe, expect, it } from "vitest";
import { frameworks } from "../contract/frameworks.js";
import { selectNamed } from "./select.js";

const known = [{ name: "react18" }, { name: "react19" }, { name: "solid2" }];

describe("selectNamed", () => {
  it("returns the named frameworks in their own order, each once", () => {
    expect(selectNamed(["solid2", "react18", "solid2"], known)).toEqual([{ name: "react18" }, { name: "solid2" }]);
  });

  it("throws when no framework is left to run", () => {
    expect(() => selectNamed([], known)).toThrow("No framework to run. Known: react18, react19, solid2.");
    expect(() => selectNamed([], [])).toThrow("No framework to run.");
  });

  it("throws on an unknown name, even beside a known one", () => {
    expect(() => selectNamed(["react19", "react20"], known)).toThrow('Unknown framework "react20".');
    expect(() => selectNamed([""], known)).toThrow('Unknown framework "".');
  });
});

describe("the framework list", () => {
  it("has every supported major, and one newest major for each framework", () => {
    expect(frameworks.map(({ name }) => name)).toEqual(["react16", "react17", "react18", "react19", "solid1", "solid2"]);
    expect(frameworks.filter(({ newest }) => newest).map(({ name }) => name)).toEqual(["react19", "solid2"]);
  });
});
