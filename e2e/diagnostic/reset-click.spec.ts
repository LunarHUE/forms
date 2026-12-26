// TEMPORARY, never merge. The steps of "resetting one field leaves the others
// as they are" in specs/dirty.spec.ts, up to the assertion that failed in CI.
import { dirtyScenario as scenario } from "../contract/index.js";
import { expect, input, open, test } from "../specs/fixtures.js";

const { labels } = scenario;

for (let trial = 1; trial <= 25; trial += 1) {
  // Each test gets a fresh context, and the shared fixture records its input events.
  test(`fill then reset ${trial}`, async ({ page }, testInfo) => {
    const reached = (stage: string): void => {
      testInfo.annotations.push({ type: "stage", description: stage });
    };
    await open(page, "dirty");
    const name = input(page, labels.name);
    const email = input(page, labels.email);
    await name.fill("Grace Hopper");
    await email.fill("grace@example.com");
    reached("click started");
    await page.getByRole("button", { name: labels.resetEmail }).click();
    reached("click returned");
    await expect(email).toHaveValue("ada@example.com");
  });
}
