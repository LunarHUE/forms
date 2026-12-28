import type { Locator } from "@playwright/test";

import { expect, hydrated, test } from "./fixtures";

const ARTICLE = "/react/comparisons/business-app";
const CHARTS = [
  "Total JavaScript as pages are added",
  "JavaScript each page adds",
  "Opening login first, and the whole app",
];

const VIEWER = 'astro-island[component-export="DaybookViewer"]';
const SOURCES = "**/comparisons/business-app/source/**";

/** Picks from one of the viewer's selects with a mouse. */
async function pick(select: Locator, option: string) {
  await select.click();
  await select.page().getByRole("option", { name: option, exact: true }).click();
  await expect(select).toHaveText(option);
}

test("the business app article shows its charts, which share one compression", async ({ page }) => {
  await page.goto(ARTICLE);
  for (const name of CHARTS) await expect(page.getByRole("figure", { name })).toBeVisible();
  await expect(page.getByText("This chart has no measurements yet.")).toHaveCount(0);

  const growth = page.getByRole("figure", { name: CHARTS[0] });
  await growth.scrollIntoViewIfNeeded();
  await expect(page.locator("astro-island[ssr]").filter({ has: growth })).toHaveCount(0);
  await growth.getByRole("tab", { name: "Brotli" }).click();

  // This chart hydrates later and picks up the choice.
  const visit = page.getByRole("figure", { name: CHARTS[2] });
  await visit.scrollIntoViewIfNeeded();
  await expect(visit.getByRole("tab", { name: "Brotli" })).toHaveAttribute("aria-selected", "true");
});

test("the viewer opens on the invoice, then runs and shows the quote", async ({ page }) => {
  await page.goto(ARTICLE);
  const viewer = page.locator('[data-slot="demo"]');
  await expect(viewer).toHaveCount(1);
  await viewer.scrollIntoViewIfNeeded();
  await hydrated(page, VIEWER);

  const screen = viewer.getByRole("combobox", { name: "Screen" });
  await expect(screen).toHaveText("New invoice");
  const app = viewer.locator("iframe").contentFrame();
  await expect(app.getByRole("heading", { name: "New invoice", level: 1 })).toBeVisible();

  await pick(screen, "New product");
  await expect(app.getByRole("heading", { name: "New product", level: 1 })).toBeVisible();
  // The app's own links move the select too.
  await app.getByRole("link", { name: "New quote" }).click();
  await expect(screen).toHaveText("New quote");
  await expect(app.getByRole("textbox", { name: /^Title/ })).toBeVisible();

  await pick(viewer.getByRole("combobox", { name: "Library" }), "React Hook Form");
  await expect(viewer.locator("iframe")).toHaveAttribute("title", "Daybook built with React Hook Form");
  await expect(app.getByRole("heading", { name: "New quote", level: 1 })).toBeVisible();

  await viewer.getByRole("tab", { name: "Code" }).click();
  await expect(viewer.getByRole("region", { name: "React Hook Form, quote.tsx" })).toContainText("createQuote");
  await pick(viewer.getByRole("combobox", { name: "First file" }), "valibotResolver.ts");
  await expect(viewer.getByRole("region", { name: "React Hook Form, valibotResolver.ts" })).toContainText("safeParse");
  await pick(viewer.getByRole("combobox", { name: "First library" }), "LunarHUE Forms");
  await expect(viewer.getByRole("region", { name: "LunarHUE Forms, quote.tsx" })).toContainText("defineDocument");
});

// The first iframe is in the page's HTML and can finish loading before the island
// hydrates. Holding back the island's script makes that happen every time.
test("a link in the first preview moves the screen select", async ({ page }) => {
  let release = () => {};
  const released = new Promise<void>((resolve) => (release = resolve));
  await page.route(/\/_astro\/DaybookViewer\.[^/]*\.js$/, async (route) => {
    await released;
    await route.continue();
  });
  await page.goto(ARTICLE);
  const viewer = page.locator('[data-slot="demo"]');
  await viewer.scrollIntoViewIfNeeded();
  const app = viewer.locator("iframe").contentFrame();
  const link = (name: string) => app.getByRole("link", { name });
  const screen = viewer.getByRole("combobox", { name: "Screen" });

  // Loaded and used before hydration.
  await link("New customer").click();
  await expect(app.getByRole("heading", { name: "New customer", level: 1 })).toBeVisible();
  await expect.poll(() => viewer.locator("iframe").evaluate((frame: HTMLIFrameElement) => frame.contentDocument?.readyState)).toBe("complete");
  await expect(page.locator(`${VIEWER}[ssr]`)).toHaveCount(1);
  release();
  await hydrated(page, VIEWER);
  await expect(screen).toHaveText("New customer");

  await link("New product").click();
  await expect(screen).toHaveText("New product");

  // Reset and another library each load a new iframe, on the current screen.
  await viewer.getByRole("button", { name: "Reset" }).click();
  await expect(app.getByRole("heading", { name: "New product", level: 1 })).toBeVisible();
  await link("New quote").click();
  await expect(screen).toHaveText("New quote");
  await pick(viewer.getByRole("combobox", { name: "Library" }), "TanStack Form");
  await expect(viewer.locator("iframe")).toHaveAttribute("src", /\/tanstack\/index\.html#\/quote$/);
  await expect(app.getByRole("heading", { name: "New quote", level: 1 })).toBeVisible();
  await link("Your account").click();
  await expect(screen).toHaveText("Your account");

  // The app reloads inside the same iframe.
  await viewer.locator("iframe").evaluate(async (frame: HTMLIFrameElement) => {
    const loaded = new Promise((resolve) => frame.addEventListener("load", resolve, { once: true }));
    frame.contentWindow?.location.reload();
    await loaded;
  });
  await link("New invoice").click();
  await expect(screen).toHaveText("New invoice");
});

test("the preview runs without the island, and the page carries no source", async ({ page, request, consoleErrors }) => {
  const html = await (await request.get(ARTICLE)).text();
  expect(html).toMatch(/<iframe[^>]*src="\/comparisons\/business-app\/lunarhue\/index\.html#\/invoice"/);
  expect(html).not.toContain("defineDocument(");
  // The page was 1.25 MB with every file's highlighted source in it.
  expect(html.length).toBeLessThan(500_000);

  await page.route(/\/_astro\/DaybookViewer\.[^/]*\.js$/, (route) => route.abort());
  const app = page.locator('[data-slot="demo"] iframe').contentFrame();
  // No scrolling first: the app loads with the page.
  await page.goto(ARTICLE);
  await expect(app.getByRole("heading", { name: "New invoice", level: 1 })).toBeAttached();
  await expect(page.locator(`${VIEWER}[ssr]`)).toHaveCount(1);

  // The script this test blocked.
  expect(consoleErrors.every((error) => error.includes("ERR_FAILED"))).toBe(true);
  consoleErrors.length = 0;
});

test("the code view fetches the files it shows, and can retry", async ({ page, consoleErrors }) => {
  const requested: string[] = [];
  let fail = true;
  await page.route(SOURCES, async (route) => {
    requested.push(new URL(route.request().url()).pathname);
    await (fail ? route.fulfill({ status: 500 }) : route.continue());
  });
  await page.goto(ARTICLE);
  const viewer = page.locator('[data-slot="demo"]');
  await viewer.scrollIntoViewIfNeeded();
  await hydrated(page, VIEWER);
  expect(requested).toEqual([]);

  await viewer.getByRole("tab", { name: "Code" }).click();
  const code = viewer.getByRole("region", { name: "LunarHUE Forms, invoice.tsx" });
  await expect(code.getByRole("alert")).toContainText("Couldn't load invoice.tsx.");
  fail = false;
  await code.getByRole("button", { name: "Try again" }).click();
  await expect(code).toContainText("createInvoice");
  expect(new Set(requested).size).toBeLessThanOrEqual(2);

  // A file already read is not fetched again.
  const file = viewer.getByRole("combobox", { name: "First file" });
  await pick(file, "define-document.ts");
  await expect(viewer.getByRole("region", { name: "LunarHUE Forms, define-document.ts" })).toContainText("defineDocument");
  const before = requested.length;
  await pick(file, "invoice.tsx");
  await expect(code).toContainText("createInvoice");
  expect(requested).toHaveLength(before);

  // The 500s this test asked for.
  expect(consoleErrors.every((error) => error.includes("500"))).toBe(true);
  consoleErrors.length = 0;
});

test("a short file fills its pane", async ({ page }) => {
  await page.goto(ARTICLE);
  const viewer = page.locator('[data-slot="demo"]');
  await viewer.scrollIntoViewIfNeeded();
  await hydrated(page, VIEWER);
  await pick(viewer.getByRole("combobox", { name: "Screen" }), "New customer");
  await viewer.getByRole("tab", { name: "Code" }).click();
  const region = viewer.getByRole("region", { name: "LunarHUE Forms, create-customer.tsx" });
  await expect(region.locator("figure")).toBeVisible();
  const bottoms = await region.evaluate((element) => ({
    region: element.getBoundingClientRect().bottom,
    panel: element.closest('[role="tabpanel"]')!.getBoundingClientRect().bottom,
    code: element.querySelector("figure")!.getBoundingClientRect().height,
    height: element.clientHeight,
  }));
  expect(Math.abs(bottoms.region - bottoms.panel)).toBeLessThanOrEqual(1);
  expect(bottoms.code).toBeGreaterThanOrEqual(bottoms.height - 1);
});

test("the viewer's controls work from the keyboard", async ({ page }) => {
  await page.goto(ARTICLE);
  const viewer = page.locator('[data-slot="demo"]');
  await viewer.scrollIntoViewIfNeeded();
  await hydrated(page, VIEWER);

  const screen = viewer.getByRole("combobox", { name: "Screen" });
  await screen.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("option", { name: "New invoice" })).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(screen).toHaveText("New quote");
  await expect(screen).toBeFocused();

  await viewer.getByRole("tab", { name: "Preview" }).focus();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  await expect(viewer.getByRole("tab", { name: "Code" })).toHaveAttribute("aria-selected", "true");
  await expect(viewer.getByRole("region", { name: "LunarHUE Forms, quote.tsx" })).toContainText("createQuote");
});

test.describe("on a touch screen", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 375, height: 800 } });

  test("the viewer's selects are native", async ({ page }) => {
    await page.goto(ARTICLE);
    const viewer = page.locator('[data-slot="demo"]');
    await viewer.scrollIntoViewIfNeeded();
    await hydrated(page, VIEWER);
    const screen = viewer.getByRole("combobox", { name: "Screen" });
    await expect(screen).toHaveCount(1);
    await screen.selectOption({ label: "New quote" });
    await expect(viewer.locator("iframe").contentFrame().getByRole("heading", { name: "New quote", level: 1 })).toBeVisible();
  });
});

test("the business app article fits a phone", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto(ARTICLE);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
});

test("the Markdown copy has a table for every chart", async ({ request }) => {
  const markdown = await (await request.get(`${ARTICLE}.md`)).text();
  for (const name of CHARTS) expect(markdown).toContain(`**${name}**\n\n| `);
  expect(markdown).toContain("| Invoice to quote | ");
  expect(markdown).toContain("After gzip, adding quotes");
  expect(markdown).toContain("[Open the interactive comparison and source files](");
  expect(markdown).not.toMatch(/<Daybook/);
});
