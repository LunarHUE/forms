// @vitest-environment jsdom
import { act, createElement, type ReactElement } from "react";
import { createRoot, hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { setEncoding } from "./encoding";
import { FirstVisit } from "./FirstVisit";
import { FIXTURE } from "./fixture";
import { JavaScriptGrowth } from "./JavaScriptGrowth";
import { JavaScriptSteps } from "./JavaScriptSteps";

let host: HTMLElement;
let root: Root | undefined;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.body.appendChild(document.createElement("div"));
});
afterEach(() => {
  act(() => {
    root?.unmount();
    setEncoding("gzip");
  });
  root = undefined;
  host.remove();
  vi.unstubAllGlobals();
});

const render = (element: ReactElement) =>
  act(() => {
    root = createRoot(host);
    root.render(element);
  });

const find = (selector: string, scope: ParentNode = host) => {
  const element = scope.querySelector<HTMLElement>(selector);
  if (!element) throw new Error(`Nothing matches ${selector}`);
  return element;
};
/** The table's cells, one string per row. */
const table = () => [...host.querySelectorAll("tr")].map((row) => [...row.children].map((cell) => cell.textContent).join(" | "));
const press = (key: string) =>
  act(() => {
    find("[role=slider]").dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
  });
const choose = (label: string, scope: ParentNode = host) =>
  act(() => [...scope.querySelectorAll<HTMLElement>("[role=tab]")].find((button) => button.textContent === label)?.click());

describe("JavaScriptGrowth", () => {
  it("starts at the last stage and draws every stage of every library", () => {
    render(createElement(JavaScriptGrowth, { metrics: FIXTURE }));
    expect(find("[role=slider]").getAttribute("aria-valuetext")).toBe(
      "Stage 9 of 9, company added. LunarHUE Forms 105.00 kB, TanStack Form 108.00 kB, React Hook Form 110.00 kB",
    );
    const lines = [...host.querySelectorAll("polyline")];
    expect(lines.map((line) => line.getAttribute("points")?.split(" ").length)).toEqual([9, 9, 9]);
    // The largest value is near the top and the smallest near the bottom, on a labelled logarithmic scale.
    const heights = lines.flatMap((line) => [...(line.getAttribute("points") ?? "").matchAll(/,(\S+)/g)].map(([, y]) => Number(y)));
    expect(Math.min(...heights)).toBeCloseTo(5.36, 1);
    expect(Math.max(...heights)).toBeCloseTo(94.64, 1);
    expect(host.textContent).toContain("Logarithmic scale, fitted to these sizes. It doesn't start at 0.");
    expect(table()).toHaveLength(10);
    expect(table()[1]).toBe("App shell | 50,000 B | 50,000 B | 50,000 B");
  });

  it("moves through the stages with the keyboard and stops at the ends", () => {
    render(createElement(JavaScriptGrowth, { metrics: FIXTURE }));
    const slider = find("[role=slider]");
    press("ArrowRight");
    expect(slider.getAttribute("aria-valuenow")).toBe("9");
    press("ArrowLeft");
    expect(slider.getAttribute("aria-valuenow")).toBe("8");
    expect(find("dl").textContent).toContain("102.00 kB");
    press("Home");
    press("ArrowLeft");
    expect(slider.getAttribute("aria-valuetext")).toContain("Stage 1 of 9, app shell.");
  });

  it("selects the stage under the pointer", () => {
    render(createElement(JavaScriptGrowth, { metrics: FIXTURE }));
    const slider = find("[role=slider]");
    slider.getBoundingClientRect = () => new DOMRect(100, 0, 900, 200);
    act(() => slider.dispatchEvent(new MouseEvent("pointermove", { clientX: 350, bubbles: true })));
    expect(slider.getAttribute("aria-valuenow")).toBe("3");
  });
});

/** The text a screen reader gets for each column of a group. */
const spoken = (group: ParentNode) => [...group.querySelectorAll("[data-slot=bundle-bar] .sr-only")].map((text) => text.textContent);
const groups = () => [...host.querySelectorAll<HTMLElement>("[role=group]")];
const names = () => groups().map((group) => document.getElementById(group.getAttribute("aria-labelledby") ?? "")?.textContent);

describe("JavaScriptSteps", () => {
  it("has a section for each page and one legend", () => {
    render(createElement(JavaScriptSteps, { metrics: FIXTURE }));
    expect(names()).toEqual(["Login", "Account", "Create customer", "Edit customer", "Product", "Invoice", "Quote", "Company"]);
    expect(host.querySelectorAll("[data-slot=chart-legend]")).toHaveLength(1);
    expect(spoken(groups()[6])).toEqual(["LunarHUE Forms: +2.00 kB", "TanStack Form: \u22122.00 kB", "React Hook Form: 0 B"]);
    expect(table()[7]).toBe("Invoice to quote | +2,000 B | \u22122,000 B | 0 B");
  });

  it("draws a negative column under the zero line", () => {
    render(createElement(JavaScriptSteps, { metrics: FIXTURE }));
    const [positive, negative, none] = [...groups()[6].querySelectorAll<HTMLElement>("[data-slot=bundle-fill]")].map(
      ({ style }) => ({ bottom: Number.parseFloat(style.bottom), height: Number.parseFloat(style.height) }),
    );
    expect(positive.bottom).toBeGreaterThan(0);
    expect(negative.bottom + negative.height).toBeCloseTo(positive.bottom);
    expect(negative.height).toBeCloseTo(positive.height);
    expect(none.height).toBe(0);
  });
});

it("FirstVisit keeps the startup shell apart from a first visit to login", () => {
  render(createElement(FirstVisit, { metrics: FIXTURE }));
  expect(table().slice(0, 2)).toEqual([
    "Library | Startup shell | Login, first visit | All pages",
    "LunarHUE Forms | 52,000 B | 66,000 B | 105,000 B",
  ]);
  expect(names()).toEqual(["Startup shell", "Login, first visit", "All pages"]);
  expect(spoken(groups()[2])).toEqual(["LunarHUE Forms: 105.00 kB", "TanStack Form: 108.00 kB", "React Hook Form: 110.00 kB"]);
});

it("shares the compression between separate islands", () => {
  const other = document.body.appendChild(document.createElement("div"));
  const otherRoot = createRoot(other);
  render(createElement(JavaScriptGrowth, { metrics: FIXTURE }));
  act(() => otherRoot.render(createElement(FirstVisit, { metrics: FIXTURE })));
  choose("Brotli", other);
  expect(find("[role=tab][aria-selected=true]").textContent).toBe("Brotli");
  expect(find("dl").textContent).toContain("52.50 kB");
  expect(host.textContent).toContain("CSS isn't counted. Brotli quality 11, each file compressed on its own.");
  act(() => otherRoot.unmount());
  other.remove();
});

it("hydrates server markup after the reader changed the compression", async () => {
  const element = createElement(JavaScriptGrowth, { metrics: FIXTURE });
  host.innerHTML = renderToString(element);
  setEncoding("minified");
  const onRecoverableError = vi.fn();
  await act(async () => {
    root = hydrateRoot(host, element, { onRecoverableError });
  });
  expect(onRecoverableError).not.toHaveBeenCalled();
  expect(find("[role=tab][aria-selected=true]").textContent).toBe("Minified");
});

it.each([JavaScriptGrowth, JavaScriptSteps, FirstVisit])("$name says when nothing is measured", (Chart) => {
  render(createElement(Chart));
  expect(host.textContent).toContain("no measurements yet");
  expect(host.querySelector("table")).toBeNull();
});
