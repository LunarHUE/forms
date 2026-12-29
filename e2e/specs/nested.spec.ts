import { consoleProblems, expect, input, open, test } from "./fixtures.js";

test("blurring a nested field validates it without flagging its untouched sibling", async ({ page }) => {
  const problems = consoleProblems(page);
  await open(page, "nested");
  const city = input(page, "City");
  const street = input(page, "Street");
  await city.focus();
  await page.keyboard.press("Tab");
  await expect(street).toBeFocused();
  await expect(city).toHaveAttribute("aria-invalid", "true");
  await expect(street).not.toHaveAttribute("aria-invalid", "true");

  await city.fill("London");
  await expect(city).not.toHaveAttribute("aria-invalid", "true");
  await expect(street).toHaveAttribute("aria-invalid", "true");
  expect(problems).toEqual([]);
});

test("moving a focused row without moveBefore waits for a real blur to touch and validate it", async ({ page }) => {
  const problems = consoleProblems(page);
  await page.addInitScript(() => { Reflect.deleteProperty(Element.prototype, "moveBefore"); });
  await open(page, "nested");
  const first = input(page, "Recipient 1");
  const last = input(page, "Recipient 3");
  await first.press("Alt+End");
  await expect(first).toHaveValue("Ada");
  await expect(last).toBeFocused();
  await expect(last).toHaveAttribute("data-touched", "false");
  await expect(last).not.toHaveAttribute("aria-invalid", "true");

  await page.keyboard.press("Tab");
  await expect(last).toHaveAttribute("data-touched", "true");
  await expect(last).toHaveAttribute("aria-invalid", "true");
  expect(problems).toEqual([]);
});
