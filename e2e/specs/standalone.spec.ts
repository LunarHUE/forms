import type { Locator, Page } from "@playwright/test";
import { clientEntry, standaloneScenario, testIds } from "../contract/index.js";
import { consoleProblems, expect, input, test } from "./fixtures.js";

// A form from the standalone `define`, used before and after it hydrates.

const { labels, route, shown, definition } = standaloneScenario;
const { defaultValues } = definition;

/** Opens the page with its script held back. The returned function lets the script through and waits for hydration. */
async function openServerHtml(page: Page): Promise<() => Promise<void>> {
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
  await page.goto(route, { waitUntil: "commit" });
  await requested;
  const probe = page.getByTestId(testIds.probe);
  await expect(probe).toBeEmpty();
  return async () => {
    await expect(probe).toBeEmpty();
    release?.();
    await expect(probe).not.toBeEmpty();
  };
}

/** The form's values and dirty flags, as the probe shows them now. */
async function formState(page: Page): Promise<unknown> {
  const text = await page.getByTestId(testIds.probe).textContent();
  // The probe writes the form's state, which has both members.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const { values, dirty } = JSON.parse(text ?? "null") as { readonly values: unknown; readonly dirty: unknown };
  return { values, dirty };
}

/** What a user sees of a focused input: its text and selection. */
const caret = (field: Locator) =>
  field.evaluate((element: HTMLInputElement) => ({
    focused: element === document.activeElement,
    value: element.value,
    selection: [element.selectionStart, element.selectionEnd, element.selectionDirection],
  }));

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
