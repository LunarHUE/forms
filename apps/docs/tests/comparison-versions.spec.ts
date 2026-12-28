import { readdirSync } from "node:fs";

import { comparisonVersions } from "../src/lib/comparison-versions";
import { expect, test } from "./fixtures";

const PAGES = readdirSync("src/content/docs/comparisons").map((file) => file.replace(/\.mdx$/, ""));

for (const id of PAGES) {
  test(`the ${id} comparison lists its versions once, at the end`, async ({ page }) => {
    const versions = comparisonVersions(id);
    expect(versions.length).toBeGreaterThan(0);

    await page.goto(`/react/comparisons/${id}`);
    const list = page.getByRole("list", { name: "Measured with" });
    await expect(list).toHaveCount(1);
    await expect(list.getByRole("listitem")).toHaveText(versions.map(({ name, version }) => `${name} ${version}`));
    expect(await page.locator("article > :last-child").evaluate((element) => element.tagName)).toBe("FOOTER");
  });
}

test("a guide has no versions footer", async ({ page }) => {
  await page.goto("/react/basics/fields");
  await expect(page.locator("article")).toBeVisible();
  await expect(page.locator("article footer")).toHaveCount(0);
});
