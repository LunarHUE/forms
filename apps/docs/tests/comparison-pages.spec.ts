import { hasGetForm, SCENARIOS, type Scenario } from "../../../comparisons/scenarios";
import { expect, hydrated, test } from "./fixtures";

const isScenario = (id: string): id is Scenario => Object.hasOwn(SCENARIOS, id);

for (const scenario of Object.keys(SCENARIOS).filter(isScenario)) {
  const title = SCENARIOS[scenario];
  const get = hasGetForm(scenario);

  test(`the ${scenario} page loads one preview, its own`, async ({ page }) => {
    const loaded = new Set<string>();
    page.on("request", (request) => {
      const { pathname } = new URL(request.url());
      if (pathname.startsWith("/comparisons/")) loaded.add(pathname.split("/").slice(2, 4).join("/"));
    });

    await page.goto(`/react/comparisons/${scenario}`);
    const preview = page.locator("iframe");
    await expect(preview).toHaveCount(1);
    await expect(preview).toHaveAttribute("title", `${title} form built with LunarHUE ${get ? "native readers" : "Forms"}`);
    await preview.scrollIntoViewIfNeeded();
    await expect(preview.contentFrame().locator("form")).toBeVisible();
    expect([...loaded]).toEqual([`${scenario}/${get ? "readers" : "lunarhue"}`]);

    const name = get ? "Server code that reads the URL" : "JavaScript the browser downloads";
    const chart = page.locator("[data-slot=bundle-chart]").filter({ hasText: name });
    await expect(chart.locator("[data-slot=bundle-section]")).toHaveCount(get ? 1 : 3);
    await chart.scrollIntoViewIfNeeded();
    await hydrated(page, "astro-island:has([data-slot=bundle-chart])");
    await chart.getByText("Exact values").click();
    // The header and one row for each implementation.
    await expect(chart.getByRole("table", { name }).getByRole("row")).toHaveCount(get ? 3 : 6);
    await expect(page.getByText("Not measured")).toHaveCount(0);

    const markdown = await page.request.get(`/react/comparisons/${scenario}.md`);
    expect(await markdown.text()).toContain(
      `[Open the interactive comparison and source files](https://`,
    );
  });
}

test.describe("without JavaScript", () => {
  test.use({ javaScriptEnabled: false });

  test("the page's HTML has the preview, with its form", async ({ page }) => {
    await page.goto("/react/comparisons/login");
    await expect(page.locator("iframe").contentFrame().getByLabel("Email", { exact: true })).toBeVisible();
  });
});

test("sources load when the reader opens the code, and can be retried", async ({ page, consoleErrors }) => {
  const loaded: string[] = [];
  page.on("request", (request) => {
    const { pathname } = new URL(request.url());
    if (pathname.startsWith("/comparisons/source/")) loaded.push(pathname);
  });
  await page.goto("/react/comparisons/login");
  await hydrated(page, "astro-island:has([data-slot=demo])");
  expect(loaded).toEqual([]);

  await page.route("**/comparisons/source/**", (route) => route.abort(), { times: 1 });
  await page.getByRole("tab", { name: "Code", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Couldn't load react/lunarhue/App.tsx.");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("region", { name: "LunarHUE Forms, react/lunarhue/App.tsx" })).toContainText("defineForm");
  expect(new Set(loaded)).toEqual(new Set(["/comparisons/source/login/react/lunarhue/App.tsx.json"]));
  // The browser logs the request this test aborted.
  consoleErrors.length = 0;
});
