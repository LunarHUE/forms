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
