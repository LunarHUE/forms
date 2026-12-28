import { expect, test } from "./fixtures";

for (const library of ["lunarhue", "tanstack", "rhf", "formisch", "native"]) {
  test.describe(`${library} registration`, () => {
    test.beforeEach(({ page }) => page.goto(`/comparisons/registration/${library}/index.html`));

    test("checks the username as the user types", async ({ page }) => {
      const username = page.getByLabel("Username", { exact: true });
      const checking = page.getByText("Checking availability");
      const tooShort = page.getByText("Use at least 3 characters");
      const taken = page.getByText("That username is taken");

      await username.fill("ad");
      await expect(tooShort).toBeVisible();
      await expect(checking).toBeHidden();
      // Nothing else on the page has been edited yet.
      await expect(page.getByRole("alert")).toHaveCount(1);

      await username.fill("ada");
      await expect(checking).toBeVisible();
      await expect(taken).toBeVisible();
      await expect(checking).toBeHidden();
      await expect(username).toHaveAttribute("aria-invalid", "true");

      await username.fill("reader");
      await expect(taken).toBeHidden();
      await expect(checking).toBeHidden();
      await expect(page.getByRole("alert")).toHaveCount(0);
    });

    test("waits for typing to pause and drops answers to older usernames", async ({ page }) => {
      const username = page.getByLabel("Username", { exact: true });
      const alerts = page.getByRole("alert");
      // Records every message, since a stale one could be gone before an assertion looks.
      await page.evaluate(() => {
        const seen: string[] = [];
        Object.assign(window, { seen });
        new MutationObserver(() => {
          for (const alert of document.querySelectorAll('[role="alert"]')) seen.push(alert.textContent ?? "");
        }).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
      });

      // "ada" is taken, and typing goes on before the delay ends.
      await username.fill("ada");
      await username.fill("adam");
      await expect(page.getByText("Checking availability")).toBeVisible();
      await expect(page.getByText("Checking availability")).toBeHidden();

      // This time the lookup for "grace" has started when the edit replaces it.
      await username.fill("grace");
      await page.waitForTimeout(450);
      await username.fill("gracey");
      await page.waitForTimeout(1000);
      await expect(page.getByText("Checking availability")).toBeHidden();
      await expect(alerts).toHaveCount(0);
      expect(await page.evaluate(() => Reflect.get(window, "seen"))).not.toContain("That username is taken");
    });

    test("compares the passwords when either one changes", async ({ page }) => {
      const password = page.getByLabel("Password", { exact: true });
      const confirm = page.getByLabel("Confirm password", { exact: true });
      const mismatch = page.getByText("Passwords don't match");

      await password.fill("short");
      await expect(page.getByText("Use at least 8 characters")).toBeVisible();
      await expect(page.getByRole("alert")).toHaveCount(1);
      await password.fill("example-only");
      await expect(page.getByRole("alert")).toHaveCount(0);

      await confirm.fill("example");
      await expect(mismatch).toBeVisible();
      await confirm.fill("example-only");
      await expect(mismatch).toBeHidden();

      await password.fill("example-changed");
      await expect(mismatch).toBeVisible();
      await password.fill("example-only");
      await expect(mismatch).toBeHidden();
    });

    test("handles an empty submit, a refusal and a retry", async ({ page }) => {
      const username = page.getByLabel("Username", { exact: true });
      const submit = page.locator('button[type="submit"]');
      const refused = page.getByText("Someone just took that username");
      const status = page.getByRole("status");

      await submit.click();
      await expect(page.getByText("Use at least 3 characters")).toBeVisible();
      await expect(page.getByText("Use at least 8 characters")).toBeVisible();
      await expect(page.getByText("Confirm your password")).toBeVisible();

      // The lookup calls "linus" free. Only the server refuses it.
      await username.fill("linus");
      await page.getByLabel("Password", { exact: true }).fill("example-only");
      await page.getByLabel("Confirm password", { exact: true }).fill("example-only");
      await submit.click();
      await expect(submit).toBeDisabled();
      await expect(refused).toBeVisible();
      await expect(submit).toBeEnabled();
      await expect(status).toBeEmpty();

      await username.fill("reader");
      await submit.click();
      await expect(status).toHaveText("Account created");
      await expect(refused).toBeHidden();
      await expect(page.getByRole("alert")).toHaveCount(0);
    });

    test("submits while the username check is still running", async ({ page }) => {
      await page.getByLabel("Password", { exact: true }).fill("example-only");
      await page.getByLabel("Confirm password", { exact: true }).fill("example-only");
      const username = page.getByLabel("Username", { exact: true });
      const status = page.getByRole("status");

      await username.fill("ada");
      await username.press("Enter");
      await expect(page.getByText("That username is taken")).toBeVisible();
      await expect(page.locator('button[type="submit"]')).toBeEnabled();
      await expect(status).toBeEmpty();

      await username.fill("reader");
      await username.press("Enter");
      await expect(status).toHaveText("Account created");
    });
  });
}
