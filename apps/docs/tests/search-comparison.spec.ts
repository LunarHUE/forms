import { readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import type { Page } from "@playwright/test";

import { GET as plain } from "../../../comparisons/search/get/plain/server";
import { GET as readers } from "../../../comparisons/search/get/readers/server";
import { expect, hydrated, pick, select, test } from "./fixtures";

const servers = { readers, plain };
const previews = [...Object.keys(servers), "lunarhue", "tanstack", "rhf", "formisch"];
const styles = new URL("../../../comparisons/search/shared/styles.css", import.meta.url);

/** The same steps for all six previews and the real servers. */
async function searchTrails(page: Page) {
  const query = page.getByLabel("Trail or place");
  const distance = page.getByLabel("Longest distance in km");
  const dogs = page.getByLabel("Dogs allowed");
  const submit = page.getByRole("button", { name: "Search" });
  const status = page.getByRole("status");
  const trails = page.getByRole("list", { name: "Trails" }).getByRole("listitem");
  const search = () => new URL(page.url()).search;

  await expect(status).toHaveText("7 trails");
  await expect(distance).toHaveValue("");

  // Repeated names, in the order of the form.
  await page.getByLabel("easy").check();
  await page.getByLabel("moderate").check();
  await submit.click();
  await expect(status).toHaveText("5 trails");
  expect(search()).toBe("?q=&level=easy&level=moderate&maxKm=");
  await expect(page.getByLabel("easy")).toBeChecked();
  await expect(page.getByLabel("moderate")).toBeChecked();
  await expect(page.getByLabel("hard")).not.toBeChecked();
  // The blank number stays blank instead of turning into 0.
  await expect(distance).toHaveValue("");

  await query.fill("Lake");
  await distance.fill("8");
  await dogs.check();
  await query.press("Enter");
  await expect(status).toHaveText("1 trail");
  expect(search()).toBe("?q=Lake&level=easy&level=moderate&maxKm=8&dogs=on");
  await expect(trails).toHaveText(["Heron Loop Mill Lake, easy, 4 km"]);
  await expect(query).toHaveValue("Lake");
  await expect(distance).toHaveValue("8");
  await expect(dogs).toBeChecked();

  await page.goBack();
  await expect(status).toHaveText("5 trails");
  await expect(query).toHaveValue("");
  await expect(distance).toHaveValue("");
  await expect(dogs).not.toBeChecked();
  await page.goForward();
  await expect(status).toHaveText("1 trail");
  await expect(query).toHaveValue("Lake");
  await expect(dogs).toBeChecked();

  // The browser refuses a distance below 1, so nothing is submitted.
  await distance.fill("0");
  await submit.click();
  expect(await distance.evaluate((input: HTMLInputElement) => input.validity.rangeUnderflow)).toBe(true);
  expect(search()).toBe("?q=Lake&level=easy&level=moderate&maxKm=8&dogs=on");

  // Clearing everything finds every trail again.
  await query.fill("");
  await page.getByLabel("easy").uncheck();
  await page.getByLabel("moderate").uncheck();
  await distance.fill("");
  await dogs.uncheck();
  await submit.click();
  await expect(status).toHaveText("7 trails");
  expect(search()).toBe("?q=&maxKm=");

  const start = page.url().split("?")[0];
  await page.goto(`${start}?q=${encodeURIComponent('"><b>x</b>')}&level=unknown&maxKm=1.5`);
  await expect(status).toHaveText("0 trails");
  await expect(query).toHaveValue('"><b>x</b>');
  await expect(distance).toHaveValue("");
}

for (const id of previews) {
  test(`${id} search preview answers the submitted URL`, async ({ page }) => {
    await page.goto(`/comparisons/search/${id}/index.html`);
    await searchTrails(page);
  });
}

for (const [id, get] of Object.entries(servers)) {
  test.describe(`${id} search on a server`, () => {
    test.use({ javaScriptEnabled: false });

    let server: Server;
    let origin: string;

    test.beforeAll(async () => {
      server = createServer((request, response) => {
        const url = new URL(request.url ?? "/", "http://127.0.0.1");
        if (url.pathname === "/styles.css") {
          response.setHeader("content-type", "text/css");
          response.end(readFileSync(styles));
          return;
        }
        if (url.pathname !== "/trails") {
          response.writeHead(204).end();
          return;
        }
        const answer = get(new Request(url));
        response.writeHead(answer.status, Object.fromEntries(answer.headers));
        void answer.text().then((html) => response.end(html));
      });
      await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
      const { port } = server.address() as AddressInfo;
      origin = `http://127.0.0.1:${port}`;
    });

    test.afterAll(() => new Promise((resolve) => server.close(resolve)));

    test("works without client JavaScript", async ({ page }) => {
      const requested = new Set<string>();
      page.on("request", (request) => requested.add(request.resourceType()));
      await page.goto(`${origin}/trails`);
      await searchTrails(page);
      await expect(page.locator("script")).toHaveCount(0);
      expect(requested.has("script")).toBe(false);
    });
  });
}

test("the search page keeps Native GET and React apart", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto("/react/comparisons/search");
  await hydrated(page, "astro-island:has([data-slot='demo'])");

  const frame = page.locator("iframe").contentFrame();
  await frame.getByLabel("hard").check();
  await frame.getByRole("button", { name: "Search" }).click();
  await expect(frame.getByRole("status")).toHaveText("2 trails");
  // Only the preview navigates.
  expect(new URL(page.url()).search).toBe("");
  await page.getByRole("button", { name: "Reset", exact: true }).click();
  await expect(frame.getByRole("status")).toHaveText("7 trails");

  await page.getByRole("tab", { name: "Code", exact: true }).click();
  const paths = page.locator("[data-slot=source-path]");
  const options = async (name: string) => {
    await select(page, name).click();
    const labels = await page.getByRole("option").allTextContents();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("listbox")).toHaveCount(0);
    return labels;
  };
  await expect(paths).toHaveText(["get/readers/server.ts", "get/plain/server.ts"]);
  expect(await options("Implementation")).toEqual(["LunarHUE native readers", "Plain URLSearchParams"]);
  expect(await options("Compare with")).toEqual(["None", "Plain URLSearchParams"]);
  await page.getByText("page.ts, the HTML both versions return").click();
  await expect(page.getByText("shared/page.ts", { exact: true })).toBeVisible();
  await expect(page.getByText("client.tsx, the URL and results code")).toHaveCount(0);

  const server = page.getByRole("table", { name: "Server code that reads the URL" });
  const browser = page.getByRole("table", { name: "JavaScript the browser downloads" });
  await page.getByText("Exact values").click();
  await expect(server.getByRole("rowheader")).toHaveText([/^LunarHUE native readers/, /^Plain URLSearchParams/]);
  await expect(server.getByRole("cell")).toHaveText([/^[1-9][\d,]* B$/, /^[1-9][\d,]* B$/]);
  await expect(browser).toHaveCount(0);
  await expect(page.getByText("neither version sends JavaScript to the browser")).toBeVisible();
  await expect(page.getByText(/^These docs have no server.* [\d,]+ B for LunarHUE native readers and [\d,]+ B for Plain/)).toBeVisible();

  await page.getByRole("tab", { name: "React", exact: true }).click();
  await expect(paths).toHaveText(["react/lunarhue/App.tsx"]);
  expect(await options("Implementation")).toEqual(["LunarHUE Forms", "TanStack Form", "React Hook Form", "Formisch"]);
  await pick(page, "Compare with", "React Hook Form");
  await expect(paths).toHaveText(["react/lunarhue/App.tsx", "react/rhf/App.tsx"]);
  await expect(page.getByText("page.ts, the HTML both versions return")).toHaveCount(0);
  await page.getByText("client.tsx, the URL and results code").click();
  await expect(page.getByText("shared/client.tsx", { exact: true })).toBeVisible();
  await page.getByText("Exact values").click();
  await expect(server).toHaveCount(0);
  await expect(browser.getByRole("rowheader")).toHaveCount(4);
  await expect(page.locator("iframe")).toHaveAttribute("src", "/comparisons/search/lunarhue/index.html");

  await page.setViewportSize({ width: 375, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await page.getByRole("tab", { name: "Preview" }).click();
  await expect(page.locator("iframe")).toHaveCount(1);
});

for (const width of [1440, 375]) {
  test(`the current tab's line covers the divider at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/react/comparisons/search");
    await hydrated(page, "astro-island:has([data-slot='demo'])");
    // How far each line ends above the divider under it: its row's own, or the top border of what wraps below.
    const gaps = () =>
      page.locator("[data-slot=comparison-tabs]").evaluateAll((rows) =>
        rows.map((row) => {
          const next = row.nextElementSibling?.getBoundingClientRect();
          const line = row.querySelector("[aria-selected=true]")!.getBoundingClientRect().bottom;
          const wrapped = next && next.top >= line - 2;
          return Math.round((wrapped ? next.top + 1 : row.parentElement!.getBoundingClientRect().bottom) - line);
        }),
      );
    expect(await gaps()).toEqual([0, 0, 0]);
    await page.getByRole("tab", { name: "Code", exact: true }).click();
    expect(await gaps()).toEqual([0, 0, 0]);
  });
}
