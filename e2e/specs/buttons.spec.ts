import type { Page } from "@playwright/test";
import { buttonsScenario } from "../contract/index.js";
import { consoleProblems, expect, input, open, probe, test } from "./fixtures.js";

// Submit buttons with typed arguments. Which button Enter presses and which
// one a submit event names is up to the browser, so jsdom can't show it.

const { id, labels, route } = buttonsScenario;

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

/** Expects `count` submits so far, the last with `result`, all on the page that was opened. */
async function expectSubmits(page: Page, count: number, result: string): Promise<void> {
  await expect
    .poll(async () => {
      const { submitCount, submission } = (await probe(page)).form;
      return { submitCount, submission };
    })
    .toEqual({ submitCount: count, submission: { status: "succeeded", result } });
  // A native submit would have navigated here with a query.
  expect(new URL(page.url()).pathname + new URL(page.url()).search).toBe(route);
}

test("each way to submit passes its own arguments", async ({ page }) => {
  const problems = consoleProblems(page);
  await open(page, id);
  await button(page, labels.draft).click();
  await expectSubmits(page, 1, "draft: Post");
  await button(page, labels.review).click();
  await expectSubmits(page, 2, "review: Post");

  // Enter presses the form's first submit button.
  await input(page, labels.title).fill("Post 2");
  await input(page, labels.title).press("Enter");
  await expectSubmits(page, 3, "publish: Post 2");

  await page.locator("form").evaluate((form: HTMLFormElement) => form.requestSubmit());
  await expectSubmits(page, 4, "fallback: Post 2");
  expect(problems).toEqual([]);
});

test("a button that loses its arguments submits with the fallback until it has them again", async ({ page }) => {
  await open(page, id);
  const publish = button(page, labels.publish);
  const original = await publish.elementHandle();
  await button(page, labels.toggle).click();
  await publish.click();
  await expectSubmits(page, 1, "fallback: Post");
  await input(page, labels.title).press("Enter");
  await expectSubmits(page, 2, "fallback: Post");

  await button(page, labels.toggle).click();
  await publish.click();
  await expectSubmits(page, 3, "publish: Post");
  expect(await publish.evaluate((element, first) => element === first, original)).toBe(true);
});
