import type { Locator, Page } from "@playwright/test";
import {
  appElementId,
  clientEntry,
  hydrateLaterEvent,
  hydrateTogether,
  laterElementId,
  laterParam,
  standaloneScenario,
  testIds,
} from "../contract/index.js";
import { caret, consoleProblems, expect, formState, input, test } from "./fixtures.js";

// A form from the standalone `define`, used before and after it hydrates.

const { labels, route, shown, definition } = standaloneScenario;
const { defaultValues } = definition;

/** Opens the page with its script held back. The returned function lets the script through and waits for hydration. */
async function openServerHtml(page: Page, path: string = route): Promise<() => Promise<void>> {
  let release: (() => void) | undefined;
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(`**/${clientEntry}`, async (request) => {
    await released;
    await request.continue();
  });
  const requested = page.waitForRequest(`**/${clientEntry}`);
  // The load event waits for the script.
  await page.goto(path, { waitUntil: "commit" });
  await requested;
  // A page with two roots hydrates both in one task, so the first probe speaks for both.
  const probe = page.getByTestId(testIds.probe).first();
  await expect(probe).toBeEmpty();
  return async () => {
    await expect(probe).toBeEmpty();
    release?.();
    await expect(probe).not.toBeEmpty();
  };
}

/** Ways "Ada Byron" gets into the focused name input, with its last two letters selected backward. */
const entries: readonly { readonly how: string; readonly enter: (name: Locator) => Promise<void> }[] = [
  {
    how: "typed into",
    enter: async (name) => {
      await name.press("End");
      await name.pressSequentially(" Byron");
      await name.press("Shift+ArrowLeft");
      await name.press("Shift+ArrowLeft");
    },
  },
  {
    // Solid's hydration script records early input events and replays them, so
    // typing alone reaches the form without the ref. This text fires no event,
    // as when a browser restores it on a reload.
    how: "put without an event into",
    enter: (name) =>
      name.evaluate((element: HTMLInputElement) => {
        element.value = "Ada Byron";
        element.setSelectionRange(7, 9, "backward");
      }),
  },
];

for (const { how, enter } of entries) {
  test(`text ${how} the server HTML reaches the form, and the input keeps its focus and selection`, async ({ page }) => {
    const problems = consoleProblems(page);
    const hydrate = await openServerHtml(page);
    const name = input(page, labels.name);
    const email = input(page, labels.email);
    const served = await name.elementHandle();
    const isServed = () => name.evaluate((element, original) => element === original, served);

    await name.click();
    await enter(name);
    const typed = { focused: true, value: "Ada Byron", selection: [7, 9, "backward"] };
    expect(await caret(name)).toEqual(typed);
    await expect(page.getByTestId(shown("name"))).toHaveText(defaultValues.name);

    await hydrate();
    await expect.poll(() => formState(page)).toEqual({
      values: { ...defaultValues, name: "Ada Byron" },
      dirty: { name: true },
    });
    await expect(page.getByTestId(shown("name"))).toHaveText("Ada Byron");
    expect(await caret(name)).toEqual(typed);
    expect(await isServed()).toBe(true);

    // The keyboard goes on where it was: this replaces the selected "on".
    await page.keyboard.type("ne");
    await expect(page.getByTestId(shown("name"))).toHaveText("Ada Byrne");
    expect(await caret(name)).toMatchObject({ focused: true, value: "Ada Byrne", selection: [9, 9, expect.any(String)] });
    await email.fill("ada@home.example");
    await expect(page.getByTestId(shown("email"))).toHaveText("ada@home.example");
    await expect.poll(() => formState(page)).toEqual({
      values: { name: "Ada Byrne", email: "ada@home.example" },
      dirty: { name: true, email: true },
    });
    await expect(name).toHaveValue("Ada Byrne");
    expect(await isServed()).toBe(true);
    expect(problems).toEqual([]);
  });
}

for (const { how, enter } of entries) {
  test(`text ${how} the second of two roots that hydrate together stays in its input and reaches its form`, async ({ page }) => {
    const problems = consoleProblems(page);
    const hydrate = await openServerHtml(page, `${route}?${laterParam}=${hydrateTogether}`);
    const first = page.locator(`#${appElementId}`);
    const second = page.locator(`#${laterElementId}`);
    const name = input(second, labels.name);
    const served = await name.elementHandle();
    await name.click();
    await enter(name);

    await hydrate();
    const secondState = { values: { ...defaultValues, name: "Ada Byron" }, dirty: { name: true } };
    await expect.poll(() => formState(second)).toEqual(secondState);
    await expect(second.getByTestId(shown("name"))).toHaveText("Ada Byron");
    expect(await name.evaluate((element, original) => element === original, served)).toBe(true);
    expect(await caret(name)).toEqual({ focused: true, value: "Ada Byron", selection: [7, 9, "backward"] });

    await input(first, labels.name).fill("Grace");
    await expect.poll(() => formState(first)).toEqual({ values: { ...defaultValues, name: "Grace" }, dirty: { name: true } });
    expect(await formState(second)).toEqual(secondState);
    expect(problems).toEqual([]);
  });
}

/** Opens two copies of the page in separate roots. The first is live and has been typed in, the second is server HTML. */
async function openTwoRoots(page: Page) {
  await page.goto(`${route}?${laterParam}`);
  const first = page.locator(`#${appElementId}`);
  const later = page.locator(`#${laterElementId}`);
  await expect(first.getByTestId(testIds.probe)).not.toBeEmpty();
  await input(first, labels.name).click();
  await input(first, labels.name).press("End");
  await page.keyboard.type(" King");
  const firstState = { values: { ...defaultValues, name: "Ada King" }, dirty: { name: true } };
  await expect.poll(() => formState(first)).toEqual(firstState);
  await expect(later.getByTestId(testIds.probe)).toBeEmpty();
  return {
    first,
    firstState,
    later,
    hydrate: async () => {
      await expect(later.getByTestId(testIds.probe)).toBeEmpty();
      await page.evaluate((type) => document.dispatchEvent(new Event(type)), hydrateLaterEvent);
      await expect(later.getByTestId(testIds.probe)).not.toBeEmpty();
    },
  };
}

for (const { how, enter } of entries) {
  test(`text ${how} a root that hydrates after another was used stays in its input and reaches its form`, async ({ page }) => {
    const problems = consoleProblems(page);
    const { first, firstState, later, hydrate } = await openTwoRoots(page);
    const name = input(later, labels.name);
    const served = await name.elementHandle();
    const isServed = () => name.evaluate((element, original) => element === original, served);

    await name.click();
    await enter(name);
    const typed = { focused: true, value: "Ada Byron", selection: [7, 9, "backward"] };
    expect(await caret(name)).toEqual(typed);
    await expect(later.getByTestId(shown("name"))).toHaveText(defaultValues.name);

    await hydrate();
    expect(await isServed()).toBe(true);
    await expect.poll(() => formState(later)).toEqual({
      values: { ...defaultValues, name: "Ada Byron" },
      dirty: { name: true },
    });
    await expect(later.getByTestId(shown("name"))).toHaveText("Ada Byron");
    expect(await caret(name)).toEqual(typed);

    // The keyboard goes on where it was, in this root's form alone.
    await page.keyboard.type("ne");
    await expect.poll(() => formState(later)).toEqual({
      values: { ...defaultValues, name: "Ada Byrne" },
      dirty: { name: true },
    });
    expect(await caret(name)).toMatchObject({ focused: true, value: "Ada Byrne", selection: [9, 9, expect.any(String)] });
    expect(await isServed()).toBe(true);
    expect(await formState(first)).toEqual(firstState);
    expect(problems).toEqual([]);
  });
}

// Solid renders the second root anew, so there the typed text is gone (see
// `knownFailures`). The input and the form must still agree.
test("a root that hydrates after another was used shows what its own form has", async ({ page }) => {
  const problems = consoleProblems(page);
  const { first, firstState, later, hydrate } = await openTwoRoots(page);
  const name = input(later, labels.name);
  await name.click();
  await name.press("End");
  await name.pressSequentially(" Byron");
  await hydrate();
  await expect(name).toHaveCount(1);
  const text = await name.inputValue();
  await expect.poll(() => formState(later)).toMatchObject({ values: { ...defaultValues, name: text } });
  await expect(later.getByTestId(shown("name"))).toHaveText(text);
  await expect(name).toHaveValue(text);

  await name.fill("Grace");
  await expect.poll(() => formState(later)).toEqual({ values: { ...defaultValues, name: "Grace" }, dirty: { name: true } });
  await expect(later.getByTestId(shown("name"))).toHaveText("Grace");
  await expect(name).toHaveValue("Grace");
  expect(await formState(first)).toEqual(firstState);
  expect(problems).toEqual([]);
});
