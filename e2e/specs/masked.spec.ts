import type { Page } from "@playwright/test";
import { maskedScenario as scenario } from "../contract/index.js";
import { caret, consoleProblems, expect, formState, input, open, test } from "./fixtures.js";

// A field with a `mask`, bound to a native input with `textProps`.

const { buttons, labels } = scenario;

const amountOf = (page: Page) => input(page, labels.amount);
const press = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).click();

/** Checks that the input and the form both have `amount`. */
async function expectAmount(page: Page, amount: string): Promise<void> {
  await expect(amountOf(page)).toHaveValue(amount);
  await expect.poll(() => formState(page)).toMatchObject({ values: { amount } });
}

test("typing is masked on each edit, keeps unfinished text, and is polished only on blur", async ({ page }) => {
  const problems = consoleProblems(page);
  await open(page, "masked");
  const amount = amountOf(page);
  await amount.click();
  for (const [key, text] of [["-", "-"], ["1", "-1"], [",", "-1."], ["5", "-1.5"], ["0", "-1.50"]] as const) {
    await page.keyboard.type(key);
    await expectAmount(page, text);
  }
  await page.keyboard.press("Backspace");
  await expectAmount(page, "-1.5");
  await page.keyboard.type("0");
  await expectAmount(page, "-1.50");

  await amount.blur();
  await expectAmount(page, "-1.5");

  // The polished text takes edits as before.
  await amount.click();
  await page.keyboard.press("End");
  await page.keyboard.type("2,");
  await expectAmount(page, "-1.52.");
  await amount.fill("1,250");
  await expectAmount(page, "1.250");
  await amount.blur();
  await expectAmount(page, "1.25");
  expect(problems).toEqual([]);
});

test("a lone minus stays while the input has focus and goes on blur", async ({ page }) => {
  const problems = consoleProblems(page);
  await open(page, "masked");
  await amountOf(page).click();
  await page.keyboard.type("-");
  await expectAmount(page, "-");
  await amountOf(page).blur();
  await expectAmount(page, "");
  expect(problems).toEqual([]);
});

test("a programmatic set bypasses the mask, and typing after it and after a reset is masked", async ({ page }) => {
  const problems = consoleProblems(page);
  await open(page, "masked");
  const amount = amountOf(page);
  await amount.fill("1,5");
  await expectAmount(page, "1.5");
  await press(page, buttons.set);
  await expectAmount(page, scenario.setTo);
  await amount.fill("2,5");
  await expectAmount(page, "2.5");
  await press(page, buttons.reset);
  await expectAmount(page, "");
  await amount.click();
  await page.keyboard.type("3,5");
  await expectAmount(page, "3.5");
  expect(problems).toEqual([]);
});

test("Enter submits the masked text, and a click on submit the polished text", async ({ page }) => {
  const problems = consoleProblems(page);
  await open(page, "masked");
  const amount = amountOf(page);
  const result = page.locator("output");
  await amount.click();
  await page.keyboard.type("-1,5");
  await page.keyboard.press("Enter");
  await expect(result).toHaveText("saved -1.5");
  await amount.fill("2,50");
  // Safari doesn't focus a clicked button, so leave the input first.
  await page.keyboard.press("Tab");
  await press(page, buttons.save);
  await expect(result).toHaveText("saved 2.5");
  await expectAmount(page, "2.5");
  expect(problems).toEqual([]);
});

test("a masked edit in the middle of the text keeps the caret after it", async ({ page }) => {
  const problems = consoleProblems(page);
  await open(page, "masked");
  const amount = amountOf(page);
  await amount.click();
  await page.keyboard.type("1234");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.type(",");
  await expectAmount(page, "12.34");
  expect(await caret(amount)).toMatchObject({ focused: true, value: "12.34", selection: [3, 3, expect.any(String)] });
  await page.keyboard.type("5");
  await expectAmount(page, "12.534");
  expect(problems).toEqual([]);
});

test("text composed with an input method is masked when the composition ends", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "Only Chromium's protocol can drive an input method.");
  const problems = consoleProblems(page);
  await open(page, "masked");
  await amountOf(page).click();
  const session = await page.context().newCDPSession(page);
  for (const text of ["1", "1,", "1,2"]) {
    await session.send("Input.imeSetComposition", { text, selectionStart: text.length, selectionEnd: text.length });
    // Writing to the input now would end the composition.
    await expectAmount(page, text);
  }
  await session.send("Input.insertText", { text: "1,2" });
  await expectAmount(page, "1.2");
  await page.keyboard.type("5");
  await expectAmount(page, "1.25");
  expect(problems).toEqual([]);
});
