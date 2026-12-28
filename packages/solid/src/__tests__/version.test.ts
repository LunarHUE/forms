import * as solid from "solid-js";
import { describe, expect, it } from "vitest";
import * as calls from "#solid";
import { major } from "./solid.js";

describe("Solid version", () => {
  it("runs on the major its project names, with that major's calls", () => {
    // Only Solid 1 has `onMount`, and only Solid 2 has `isHydrating`.
    expect(calls.onMounted === Reflect.get(solid, "onMount")).toBe(major === 1);
    expect(calls.isHydrating === Reflect.get(solid, "isHydrating")).toBe(major === 2);
  });
});
