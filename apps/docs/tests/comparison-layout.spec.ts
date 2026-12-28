import { expect, test } from "./fixtures";

const PAGES = ["login", "search", "business-app"];

for (const id of PAGES) {
  test(`the ${id} comparison fills the page and has no page copy`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`/react/comparisons/${id}`);
    await expect(page.getByRole("button", { name: "Copy page" })).toHaveCount(0);
    await expect(page.locator('astro-island[component-export="CopyPage"]')).toHaveCount(0);

    // Headings are on the left edge, and text and figures reach the right one.
    const article = await page.locator("article").evaluate((element) => {
      const { left, right } = element.getBoundingClientRect();
      const edges = (selector: string) => {
        const box = element.querySelector(selector)?.getBoundingClientRect();
        return { left: Math.round((box?.left ?? NaN) - left), right: Math.round(right - (box?.right ?? NaN)) };
      };
      return { heading: edges(".prose > h2"), text: edges(".prose > h2 + p"), frame: edges('[data-slot="demo"]') };
    });
    expect(article.heading.left).toBe(0);
    expect(article.text.left).toBeGreaterThan(300);
    expect(article.text.right).toBe(0);
    expect(article.frame).toEqual({ left: 0, right: 0 });

    await page.setViewportSize({ width: 390, height: 800 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  });
}

test("a guide keeps its page copy and reading width", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/react/basics/fields");
  await expect(page.getByRole("button", { name: "Copy page" })).toBeVisible();
  expect((await page.locator("article").boundingBox())?.width).toBeLessThanOrEqual(720);
});
