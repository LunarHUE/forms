import { expect, hydrated, pick, select, test } from "./fixtures";

for (const library of ["lunarhue", "tanstack", "rhf", "formisch", "native"]) {
  test(`${library} login handles invalid input, refusal and retry`, async ({ page }) => {
    await page.goto(`/comparisons/login/${library}/index.html`);
    const email = page.getByLabel("Email", { exact: true });
    const password = page.getByLabel("Password", { exact: true });
    const submit = page.getByRole("button", { name: "Sign in" });

    await submit.click();
    await expect(page.getByText("Enter your email")).toBeVisible();
    await expect(page.getByText("Enter your password")).toBeVisible();

    await email.fill("malformed");
    await password.fill("example-only");
    await submit.click();
    await expect(page.getByText("Enter a valid email")).toBeVisible();
    await expect(page.getByText("Enter your password")).toBeHidden();

    await email.fill("locked@example.com");
    await submit.click();
    await expect(page.locator('button[type="submit"]')).toBeDisabled();
    await expect(page.getByText("Account locked")).toBeVisible();
    await expect(page.getByText("Signed in")).toBeHidden();

    await email.fill("reader@example.com");
    await submit.click();
    await expect(page.getByRole("status")).toHaveText("Signed in");
    await expect(page.getByText("Account locked")).toBeHidden();
  });
}

test("login comparison keeps one preview while comparing sources", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto("/react/comparisons/login");
  await hydrated(page, "astro-island:has([data-slot=demo])");
  const preview = page.locator('iframe[src="/comparisons/login/lunarhue/index.html"]');
  await expect(preview).toHaveCount(1);
  await page.getByRole("tab", { name: "Code", exact: true }).click();
  const paths = page.locator("[data-slot=source-path]");
  await pick(page, "Implementation", "Formisch");
  await pick(page, "Compare with", "Native HTML + JS");
  await expect(paths).toHaveText(["react/formisch/App.tsx", "native/app.js"]);
  // Picking the version on the right swaps the two.
  await pick(page, "Implementation", "Native HTML + JS");
  await expect(select(page, "Compare with")).toHaveText("Formisch");
  await pick(page, "Compare with", "None");
  await expect(paths).toHaveText(["native/app.js"]);

  // The code fills its pane, so the sideways scrollbar is at the bottom.
  const code = page.getByRole("region", { name: "Native HTML + JS, native/app.js" });
  await expect(code.locator("pre")).toBeVisible();
  expect(await code.evaluate((node) => node.clientWidth)).toBeGreaterThan(1000);
  const [region, pane] = [await code.boundingBox(), await page.locator("[data-slot=source]").boundingBox()];
  expect(region!.y + region!.height).toBeCloseTo(pane!.y + pane!.height, 0);
  expect(await code.evaluate((node) => node.querySelector("figure")!.offsetHeight >= node.clientHeight)).toBe(true);

  await page.setViewportSize({ width: 375, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await pick(page, "Compare with", "LunarHUE Forms");
  await expect(paths).toHaveCount(2);
  await page.getByRole("tab", { name: "Preview" }).click();
  await expect(preview).toBeVisible();
  await expect(page.locator("iframe")).toHaveCount(1);
});
