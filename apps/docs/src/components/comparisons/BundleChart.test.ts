// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { BundleChart, type BundleChartProps } from "./BundleChart";

const size = (gzip: number) => ({ gzip, brotli: gzip - 100, minified: gzip * 3 });

const REACT: BundleChartProps = {
  title: "JavaScript the browser downloads",
  columns: ["App", "App + forms", "Total"],
  rows: [
    { id: "lunarhue", sizes: [size(800), size(10_233), size(77_701)] },
    { id: "tanstack", sizes: [size(400), size(16_001), size(83_340)] },
    { id: "formisch", sizes: undefined },
  ],
  note: (encoding) => `Shown as ${encoding}.`,
};

let host: HTMLElement;
let root: Root;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

const render = (props: BundleChartProps) => act(() => root.render(createElement(BundleChart, props)));
const sections = () => [...host.querySelectorAll<HTMLElement>("[data-slot=bundle-section]")];
/** What a screen reader gets for each column of a section. */
const spoken = (section: HTMLElement | undefined) =>
  [...(section?.querySelectorAll("[data-slot=bundle-bar] .sr-only") ?? [])].map((text) => text.textContent);
const heights = (section: HTMLElement | undefined) =>
  [...(section?.querySelectorAll<HTMLElement>("[data-slot=bundle-fill]") ?? [])].map((fill) => Number.parseFloat(fill.style.height));
const table = () =>
  [...host.querySelectorAll("tr")].map((row) => [...row.children].map((cell) => cell.textContent).join(" | "));

it("groups every library into each cluster, in kB", () => {
  render(REACT);
  expect(sections()).toHaveLength(3);
  const [app, forms, total] = sections();
  expect(spoken(app)).toEqual(["LunarHUE Forms: 0.800 kB", "TanStack Form: 0.400 kB", "Formisch: Not measured"]);
  expect(spoken(forms)).toEqual(["LunarHUE Forms: 10.23 kB", "TanStack Form: 16.00 kB", "Formisch: Not measured"]);
  expect(spoken(total)[0]).toBe("LunarHUE Forms: 77.70 kB");
  expect(host.querySelectorAll("[data-slot=bundle-fill]")).toHaveLength(6);
});

it.each(["Gzip", "Brotli", "Minified"])("uses one labelled logarithmic scale for a wide range, %s", (label) => {
  render(REACT);
  act(() => [...host.querySelectorAll<HTMLElement>("[role=tab]")].find((tab) => tab.textContent === label)?.click());
  const plot = host.querySelector<HTMLElement>("[data-slot=bundle-plot]");
  expect(plot?.dataset["scale"]).toBe("log");
  const ticks = [...host.querySelectorAll("[data-slot=bundle-gridline]")].map((line) => Number(line.textContent));
  expect(ticks[0]).toBeGreaterThan(0);
  expect(plot?.textContent).toContain(`Logarithmic scale from ${ticks[0]} kB`);
  for (const height of sections().flatMap(heights)) {
    expect(height).toBeGreaterThan(2);
    expect(height).toBeLessThanOrEqual(100);
  }
});

it("names the libraries in one legend, in the columns' order", () => {
  render(REACT);
  expect(host.querySelectorAll("[data-slot=chart-legend]")).toHaveLength(1);
  const plot = host.querySelector("[data-slot=bundle-plot]")?.cloneNode(true) as HTMLElement;
  for (const hidden of plot.querySelectorAll(".sr-only")) hidden.remove();
  expect(plot.textContent).not.toMatch(/LunarHUE|TanStack|Formisch/);
  for (const section of sections())
    expect([...section.querySelectorAll<HTMLElement>("[data-library]")].map((bar) => bar.dataset["library"])).toEqual(["lunarhue", "tanstack", "formisch"]);
});

it("draws no column for a library without sizes", () => {
  render(REACT);
  expect(host.querySelectorAll("[data-library=formisch]")).toHaveLength(3);
  expect(host.querySelector("[data-library=formisch] [data-slot=bundle-fill]")).toBeNull();
  expect(host.querySelector("[data-slot=chart-legend]")?.textContent).toContain("FormischNot measured");
  expect(table()[3]).toBe("Formisch | Not measured | Not measured | Not measured");
});

it("changes the columns, table and note with the compression", () => {
  render(REACT);
  expect(table()[1]).toBe("LunarHUE Forms | 800 B | 10,233 B | 77,701 B");
  act(() => [...host.querySelectorAll<HTMLElement>("[role=tab]")].find((tab) => tab.textContent === "Minified")?.click());
  expect(table()[1]).toBe("LunarHUE Forms | 2,400 B | 30,699 B | 233,103 B");
  expect(spoken(sections()[0])?.[0]).toBe("LunarHUE Forms: 2.40 kB");
  expect(host.textContent).toContain("Shown as minified.");
});

it("shows one cluster for server code", () => {
  render({
    ...REACT,
    title: "Server code that reads the URL",
    columns: ["server.ts + readers"],
    rows: [
      { id: "readers", sizes: [size(430)] },
      { id: "plain", sizes: [size(311)] },
    ],
  });
  expect(host.querySelector<HTMLElement>("[data-slot=bundle-plot]")?.dataset["scale"]).toBe("linear");
  expect(host.textContent).not.toContain("Logarithmic");
  expect(host.querySelector("[data-slot=bundle-gridline]")?.textContent).toBe("0");
  expect(sections()).toHaveLength(1);
  expect(spoken(sections()[0])).toEqual(["LunarHUE native readers: 0.430 kB", "Plain URLSearchParams: 0.311 kB"]);
});

it("says how to measure when no library has sizes", () => {
  render({ ...REACT, rows: REACT.rows.map((row) => ({ ...row, sizes: undefined })) });
  expect(host.textContent).toContain("bun run comparisons:build");
  expect(host.querySelector("table, [role=tab], [data-slot=bundle-bar]")).toBeNull();
});
