import { consoleProblems, expect, input, open, test } from "./fixtures.js";

test("Enter validates and saves a draft, and the clicked submitter publishes", async ({ page }) => {
  const problems = consoleProblems(page);
  await open(page, "submission");
  const title = input(page, "Title");
  const result = page.locator("output");
  await title.press("Enter");
  await expect(page.getByRole("alert")).toHaveText("Title required");
  await expect(result).toHaveText("invalid");
  await title.fill("Hello");
  await title.press("Enter");
  await expect(result).toHaveText("draft Hello");
  await expect(page.getByRole("alert")).toBeEmpty();
  await page.getByRole("button", { name: "Publish" }).click();
  await expect(result).toHaveText("publish Hello");
  await expect(title).toHaveValue("Hello");
  expect(problems).toEqual([]);
});
