import { createFormsCore } from "@lunarhue/forms-core";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
// Relative, because core doesn't export the 0.3 form yet.
import { defineForm } from "../../core/src/define/definition.js";
import { mountForm } from "../../core/src/define/headless.js";
import { pipe } from "../../core/src/define/pipe.js";
import { connection } from "../../core/src/features/connection.js";
import { feature } from "../../core/src/features/feature.js";
import { history } from "../../core/src/features/history.js";
import { journal } from "../../core/src/features/journal.js";
import { createSubmissionEngine as engine } from "../../core/src/submission/engine.js";
import { type Hook, hookKey, logCap } from "./hook.js";
import { devtools, syncDevtools } from "./index.js";
import { mountedDevtools } from "./mounted.js";
import { patchSummary } from "./panel/log.js";

// oxlint-disable-next-line typescript/no-unsafe-type-assertion
const page = globalThis as { [hookKey]?: Hook };

/** Lets two animation frames pass: Preact runs effects after a frame, and the panel reads on the next one. */
const frame = () =>
  new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 0))));

// Loaded up front, so the collector's own import of it settles within a frame.
beforeAll(async () => {
  await import("./panel.js");
});

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
  document.body.replaceChildren();
  delete page[hookKey];
});

// As in panel.test.ts, for Preact's timeout after a paint.
afterAll(() => new Promise((resolve) => setTimeout(resolve, 50)));

/** A 0.2 form with devtools, which opens the panel. */
function legacy(id = "legacy", options?: Parameters<typeof devtools>[0]) {
  const store = createFormsCore({ plugins: [devtools(options)] }).define({ defaultValues: { name: "" } }).createStore(undefined, { id });
  const off = store.subscribeForm(() => {});
  cleanups.push(off);
  return { store, off };
}

function mounted(options?: Parameters<typeof mountedDevtools.setup>[2], onSubmit: () => unknown = () => "done") {
  const { form, dispose } = mountForm({
    definition: defineForm({ defaultValues: { name: "", rows: [{ sku: "a" }, { sku: "b" }] }, onSubmit }),
    engine,
    features: (plan, made) => pipe(plan, journal(), connection(), history(made), feature(mountedDevtools)(made, options)),
  });
  cleanups.push(dispose);
  form.connection.connect();
  return { form, dispose };
}

/** The panel's shadow root, once it is mounted. */
async function open(): Promise<ShadowRoot> {
  await frame();
  const root = document.querySelector("[data-lunarhue-forms-devtools]")?.shadowRoot;
  if (!root) throw new Error("No panel host.");
  return root;
}

function click(root: ShadowRoot, find: string | RegExp): void {
  const matches = (text: string | null) => text !== null && (typeof find === "string" ? text === find : find.test(text));
  const found = [...root.querySelectorAll("button")].find((element) => matches(element.getAttribute("aria-label")) || matches(element.textContent));
  if (!found) throw new Error(`No button ${String(find)}.`);
  found.click();
}

/** The labels in the forms menu, which it opens and closes. */
async function listed(root: ShadowRoot): Promise<(string | null)[]> {
  click(root, /Choose a form$/);
  await frame();
  const labels = [...root.querySelectorAll('[role="menuitemradio"]')].map((item) => item.textContent);
  click(root, /Choose a form$/);
  await frame();
  return labels;
}

/** Selects the form with this label in the forms menu. */
async function choose(root: ShadowRoot, label: string | RegExp): Promise<void> {
  click(root, /Choose a form$/);
  await frame();
  click(root, label);
  await frame();
}

const tabs = (root: ShadowRoot) => [...root.querySelectorAll('[role="tab"]')].map((tab) => tab.textContent);
const items = (root: ShadowRoot) => [...root.querySelectorAll(".log-item")].map((item) => item.textContent);
const chip = (root: ShadowRoot) => root.querySelector(".chip-main")?.textContent;

describe("the forms menu", () => {
  it("lists mounted forms after the 0.2 forms, and starts on a 0.2 form", async () => {
    mounted();
    legacy();
    mounted();
    const root = await open();
    expect(await listed(root)).toEqual(["legacy", expect.stringMatching(/^mounted form \d+$/), expect.stringMatching(/^mounted form \d+$/)]);
    expect(tabs(root)).toEqual(["Fields", "Log", "Plugins"]);
    click(root, "Fields");
    await frame();
    expect(chip(root)).toBe("legacy");
  });

  it("follows forms that connect, disconnect and go while the panel is open", async () => {
    legacy();
    const root = await open();
    expect(await listed(root)).toEqual(["legacy"]);
    const first = mounted();
    const second = mounted();
    await frame();
    const before = await listed(root);
    expect(before).toHaveLength(3);
    first.form.connection.disconnect();
    await frame();
    expect(await listed(root)).toEqual(["legacy", before[2]]);
    // The hook now has it last, under another id. The panel keeps its label and place.
    first.form.connection.connect();
    await frame();
    expect(await listed(root)).toEqual(before);
    second.dispose();
    await frame();
    expect(await listed(root)).toEqual(["legacy", before[1]]);
  });
});

describe("a mounted form's log", () => {
  it("is its only tab, and the 0.2 form's tab comes back with that form", async () => {
    legacy();
    mounted();
    const root = await open();
    click(root, "Fields");
    await frame();
    await choose(root, /^mounted form/);
    expect(tabs(root)).toEqual(["Log"]);
    expect(root.querySelector("section")?.getAttribute("aria-label")).toBe("Devtools log");
    expect(root.textContent).toContain("No transactions or submissions yet");
    await choose(root, "legacy");
    expect(root.querySelector("section")?.getAttribute("aria-label")).toBe("Devtools fields");
    await choose(root, /^mounted form/);
    click(root, "Log");
    await frame();
    expect(root.querySelector("section")).toBeNull();
  });

  it("follows transactions and submissions live, newest first", async () => {
    legacy();
    let finish: (() => void) | undefined;
    const { form } = mounted({}, () => new Promise<void>((resolve) => { finish = resolve; }));
    const root = await open();
    await choose(root, /^mounted form/);
    form.field("name").setValue("Ada");
    await frame();
    expect(items(root)).toHaveLength(1);
    expect(items(root)[0]).toMatch(/^#1name "" → "Ada"/);
    expect(items(root)[0]).toContain("dirty name false → true");
    form.history.undo();
    await frame();
    expect(items(root)[0]).toMatch(/^#2name "Ada" → "".*feature$/);
    const running = form.submit();
    await frame();
    expect(items(root)[0]).toBe("#3submit open");
    finish?.();
    await running;
    await frame();
    expect(items(root)[0]).toBe("#3submit succeeded");
    const cancelled = form.submit();
    form.reset();
    await cancelled;
    await frame();
    expect(items(root).find((item) => item?.includes("aborted"))).toBe("#4submit abortedform reset, cancelled or disposed");
  });

  it("follows a full log", async () => {
    legacy();
    const { form } = mounted();
    for (let index = 1; index <= logCap; index++) form.field("name").setValue(String(index));
    const root = await open();
    await choose(root, /^mounted form/);
    expect(items(root)).toHaveLength(logCap);
    form.field("name").setValue("newest");
    await frame();
    expect(items(root)).toHaveLength(logCap);
    expect(items(root)[0]).toContain('"newest"');
  });

  it("comes back with its selection and its log after a reconnect", async () => {
    legacy();
    const { form } = mounted();
    const root = await open();
    await choose(root, /^mounted form/);
    const label = chip(root);
    form.field("name").setValue("Ada");
    await frame();
    form.connection.disconnect();
    await frame();
    expect(chip(root)).toBe("No form");
    expect(tabs(root)).toEqual(["Fields", "Log", "Plugins"]);
    form.field("name").setValue("Lin");
    form.connection.connect();
    await frame();
    expect(chip(root)).toBe(label);
    expect(items(root)).toHaveLength(1);
    form.field("name").setValue("Grace");
    await frame();
    expect(items(root)).toHaveLength(2);
    expect(items(root)[0]).toContain('"Lin" → "Grace"');
  });

  it("empties when the form's enabled reads false, with the panel still open", async () => {
    legacy();
    let on = true;
    const { form } = mounted({ enabled: () => on });
    const root = await open();
    await choose(root, /^mounted form/);
    form.field("name").setValue("Ada");
    await frame();
    expect(items(root)).toHaveLength(1);
    on = false;
    syncDevtools();
    await frame();
    expect(root.textContent).toContain("No transactions or submissions yet");
  });

  it("stops reading once the panel goes", async () => {
    const { off } = legacy();
    const { form } = mounted();
    const root = await open();
    await choose(root, /^mounted form/);
    form.field("name").setValue("Ada");
    await frame();
    off();
    expect(document.querySelector("[data-lunarhue-forms-devtools]")).toBeNull();
    const [entry] = page[hookKey]?.mounted?.values() ?? [];
    if (!entry) throw new Error("The mounted form left the hook.");
    let reads = 0;
    // The panel's frame loop reads the log through this.
    const transactions = entry.transactions.items;
    Object.defineProperty(entry.transactions, "items", { get: () => { reads++; return transactions; } });
    form.field("name").setValue("Lin");
    await frame();
    // The log goes on, and only the panel's reads would count.
    expect(transactions).toHaveLength(2);
    expect(reads).toBe(0);
  });
});

it("offers Turn off devtools on a mounted form when a 0.2 form has it", async () => {
  let on = true;
  legacy("legacy", { enabled: () => on, onDisable: () => { on = false; } });
  mounted();
  const root = await open();
  await choose(root, /^mounted form/);
  click(root, "Devtools menu");
  await frame();
  click(root, "Turn off devtools");
  expect(document.querySelector("[data-lunarhue-forms-devtools]")).toBeNull();
  expect(page[hookKey]?.mounted?.size).toBe(1);
});

/** A value that contains itself. */
function loop(): object {
  const value: { self?: object } = {};
  value.self = value;
  return value;
}

describe("patchSummary", () => {
  const rows = [{ sku: "a" }, { sku: "b" }];

  it("names the one part of a value that changed", () => {
    expect(patchSummary({ member: "values", key: "rows", before: rows, after: [rows[0], { sku: "c" }] })).toEqual(["rows[1].sku", '"b" → "c"']);
    expect(patchSummary({ member: "baseline", key: "address", before: { city: "" }, after: { city: "Oslo" } })).toEqual(["baseline address.city", '"" → "Oslo"']);
  });

  it("stops at the value when rows move or go", () => {
    expect(patchSummary({ member: "values", key: "rows", before: rows, after: [rows[1], rows[0]] })).toEqual(["rows", "2 rows → 2 rows"]);
    expect(patchSummary({ member: "values", key: "rows", before: rows, after: [rows[0]] })).toEqual(["rows", "2 rows → 1 row"]);
  });

  it("ends on a value that contains itself", () => {
    expect(patchSummary({ member: "values", key: "node", before: loop(), after: loop() })[1]).toBe("1 field → 1 field");
  });

  it("shows errors by message and flags as booleans", () => {
    expect(patchSummary({ member: "errors", key: "name", before: undefined, after: [{ message: "Required" }] })).toEqual(["errors name", "none → Required"]);
    expect(patchSummary({ member: "touched", key: "name", before: undefined, after: true })).toEqual(["touched name", "false → true"]);
  });
});
