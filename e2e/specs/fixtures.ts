import { test as base, expect, type Locator, type Page } from "@playwright/test";
import {
  type Capability,
  type Framework,
  frameworks,
  type ProbeState,
  type ScenarioId,
  scenarios,
  testIds,
} from "../contract/index.js";

/** What each project passes to its specs. */
export interface Options {
  /** The framework this project runs against. Specs read only its expectations. */
  readonly framework: Framework;
}

interface Fixtures {
  /** Marks the running spec as an expected failure when the framework lists it, for every browser or for this one. */
  readonly knownFailure: undefined;
}

// Every project sets `framework`. An option needs a default, so it is the first one.
const [firstFramework] = frameworks;
if (firstFramework === undefined) throw new Error("contract/frameworks.ts lists no framework.");

/** The events a Firefox page has seen, kept in the page itself. */
interface InputLog {
  readonly entries: string[];
  dropped: number;
}

declare global {
  interface Window {
    e2eInputLog?: InputLog;
  }
}

/**
 * Runs in the page before its own scripts. Records pointer, mouse, click and
 * focus events with their target and the active element, never values or text.
 * It only listens, and keeps the log in the page so that no protocol message
 * is sent while an action runs.
 */
function recordInput(): void {
  const limit = 200;
  const log: InputLog = { entries: [], dropped: 0 };
  window.e2eInputLog = log;
  // Playwright sends only this function to the page, so its helpers live inside it.
  // oxlint-disable-next-line unicorn/consistent-function-scoping
  const describe = (target: EventTarget | null): string => {
    if (!(target instanceof Element)) return target === document ? "document" : target === window ? "window" : "none";
    const tag = target.localName;
    // The position tells apart buttons that differ only in their text.
    const position = Array.prototype.indexOf.call(document.getElementsByTagName(tag), target);
    const attributes = ["id", "type", "name", "data-testid"].flatMap((name) => {
      const value = target.getAttribute(name);
      return value === null ? [] : [`[${name}=${JSON.stringify(value)}]`];
    });
    return `${tag}#${position}${attributes.join("")}`;
  };
  const record = (type: string, target: EventTarget | null): void => {
    const time = new Date(performance.timeOrigin + performance.now()).toISOString();
    log.entries.push(
      `${time} ${type} target=${describe(target)} active=${describe(document.activeElement)} hasFocus=${document.hasFocus()}`,
    );
    if (log.entries.length > limit) {
      log.entries.shift();
      log.dropped += 1;
    }
  };
  // Shows that the recorder ran when no event follows.
  record("start", document);
  for (const type of ["pointerdown", "mousedown", "mouseup", "click", "focusin", "focusout"]) {
    window.addEventListener(type, (event) => record(type, event.target), { capture: true, passive: true });
  }
}

/** The page's input log as text, or why there is none. Never throws, and gives up on a page that doesn't answer. */
async function readInputLog(page: Page): Promise<string> {
  if (page.isClosed()) return "No input log: the page was closed.";
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<string>((resolve) => {
    timer = setTimeout(() => resolve("No input log: the page didn't answer in 2 seconds."), 2_000);
  });
  const read = page
    .evaluate(() => {
      const log = window.e2eInputLog;
      if (log === undefined) return "No input log: the recorder didn't run in this document.";
      return [`${log.dropped} earlier entries dropped.`, ...log.entries].join("\n");
    })
    .catch(() => "No input log: the page closed or navigated during the read.");
  try {
    return await Promise.race([read, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

export const test = base.extend<Fixtures & Options>({
  framework: [firstFramework, { option: true }],
  // Clicks sometimes do nothing in Firefox, and traces don't record DOM events.
  // An unexpected Firefox failure attaches the events its page saw.
  page: async ({ page, browserName }, use, testInfo) => {
    if (browserName !== "firefox") {
      await use(page);
      return;
    }
    await page.addInitScript(recordInput);
    await use(page);
    if (testInfo.status === testInfo.expectedStatus || testInfo.status === "passed") return;
    await testInfo.attach("firefox-input-events", { body: await readInputLog(page), contentType: "text/plain" });
  },
  knownFailure: [
    async ({ framework, browserName }, use, testInfo) => {
      const key = testInfo.titlePath.join(" > ");
      const note = framework.knownFailures?.[key] ?? framework.knownFailuresIn?.[browserName]?.[key];
      testInfo.fail(note !== undefined, note);
      await use(undefined);
    },
    { auto: true },
  ],
});

export { expect };

/** Skips the running spec, with the framework's reason, when the framework lacks `capability`. */
export function requires(framework: Framework, capability: Capability): void {
  const reason = framework.lacks?.[capability];
  test.skip(reason !== undefined, `${framework.name} lacks ${capability}. ${reason}`);
}

/** Opens a scenario's page and waits until it has hydrated, which is when the probe fills. */
export async function open(page: Page, id: ScenarioId): Promise<void> {
  const scenario = scenarios.find((entry) => entry.id === id);
  if (scenario === undefined) throw new Error(`No scenario "${id}".`);
  await page.goto(scenario.route);
  await expect(page.getByTestId(testIds.probe)).not.toBeEmpty();
}

/** The form's state as the probe shows it now. */
export async function probe(page: Page): Promise<ProbeState> {
  const text = await page.getByTestId(testIds.probe).textContent();
  // The probe writes JSON of exactly this shape.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return JSON.parse(text ?? "null") as ProbeState;
}

/** An input by its label. */
export const input = (page: Page | Locator, label: string): Locator => page.getByLabel(label, { exact: true });

/** The values and dirty flags of a form from the standalone `define`, as its probe shows them now. Takes one root when the page has two. */
export async function formState(page: Page | Locator): Promise<unknown> {
  const text = await page.getByTestId(testIds.probe).textContent();
  // The probe writes the form's state, which has both members.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const { values, dirty } = JSON.parse(text ?? "null") as { readonly values: unknown; readonly dirty: unknown };
  return { values, dirty };
}

/** What a user sees of a focused input: its text and selection. */
export const caret = (field: Locator) =>
  field.evaluate((element: HTMLInputElement) => ({
    focused: element === document.activeElement,
    value: element.value,
    selection: [element.selectionStart, element.selectionEnd, element.selectionDirection],
  }));

/** The element that holds an input's errors, found through its `aria-describedby`. */
export async function describedBy(page: Page, field: Locator): Promise<Locator> {
  const id = await field.getAttribute("aria-describedby");
  expect(id, "the input points at its errors").not.toBeNull();
  return page.locator(`[id="${id}"]`);
}

/** The count a render counter shows. */
export async function renders(page: Page, id: string): Promise<number> {
  return Number(await page.getByTestId(testIds.renders(id)).textContent());
}

/** Collects console errors, warnings and page errors from now on. */
export function consoleProblems(page: Page): string[] {
  const problems: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error" || message.type() === "warning") problems.push(`${message.type()}: ${message.text()}`);
  });
  page.on("pageerror", (error) => problems.push(`pageerror: ${error.message}`));
  return problems;
}
