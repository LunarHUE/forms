import type { Page } from "@playwright/test";

import { expect, test } from "./fixtures";

const lineAt = (page: Page, number: number) => page.getByRole("group", { name: `Line ${number}`, exact: true });

async function fillLine(page: Page, number: number, description: string, quantity: string, price: string) {
  const line = lineAt(page, number);
  await line.getByLabel("Description").fill(description);
  await line.getByLabel("Quantity").fill(quantity);
  await line.getByLabel("Unit price").fill(price);
}

for (const library of ["lunarhue", "tanstack", "rhf", "formisch", "native"]) {
  test.describe(`${library} invoice`, () => {
    test.beforeEach(async ({ page }) => {
      await page.goto(`/comparisons/invoice/${library}/index.html`);
    });

    test("adds up lines and keeps the others when one is removed", async ({ page }) => {
      const total = page.locator(".total");
      const add = page.getByRole("button", { name: "Add line" });
      await expect(page.getByRole("group")).toHaveCount(1);
      await expect(total).toHaveText("Total: $0.00");

      // 3 * 0.10 and 1.1 * 3 are both off in floating point.
      await fillLine(page, 1, "Stickers", "3", "0.10");
      await expect(lineAt(page, 1).getByText("Line total: $0.30")).toBeVisible();
      await add.click();
      await fillLine(page, 2, "Posters", "2", "1000");
      await add.click();
      await expect(lineAt(page, 3).getByLabel("Quantity")).toHaveValue("1");
      await fillLine(page, 3, "Pens", "3", "1.1");
      await expect(total).toHaveText("Total: $2,003.60");

      await page.getByRole("button", { name: "Remove line 2" }).click();
      await expect(add).toBeFocused();
      await expect(page.getByRole("group")).toHaveCount(2);
      await expect(lineAt(page, 1).getByLabel("Description")).toHaveValue("Stickers");
      await expect(lineAt(page, 2).getByLabel("Description")).toHaveValue("Pens");
      await expect(lineAt(page, 2).getByText("Line total: $3.30")).toBeVisible();
      await expect(total).toHaveText("Total: $3.60");

      // The remaining rows still accept edits at their new positions.
      await lineAt(page, 2).getByLabel("Quantity").fill("1.5");
      await expect(total).toHaveText("Total: $0.30");
      await lineAt(page, 2).getByLabel("Quantity").fill("10");
      await expect(total).toHaveText("Total: $11.30");

      await page.getByLabel("Customer").fill("Example Co");
      await page.getByRole("button", { name: "Create invoice" }).click();
      await expect(page.getByRole("status")).toHaveText("Invoiced Example Co for $11.30");
    });

    test("checks each line and requires at least one", async ({ page }) => {
      const submit = page.getByRole("button", { name: "Create invoice" });
      const status = page.getByRole("status");
      const alerts = page.getByRole("alert");
      await expect(alerts).toHaveCount(0);

      await submit.click();
      await expect(page.getByText("Enter a customer")).toBeVisible();
      await expect(lineAt(page, 1).getByText("Enter a description")).toBeVisible();
      await expect(lineAt(page, 1).getByText("Enter a price up to 999999.99")).toBeVisible();

      await page.getByLabel("Customer").fill("Example Co");
      await fillLine(page, 1, "Stickers", "0", "1.999");
      await expect(page.getByText("Enter a customer")).toBeHidden();
      await expect(page.getByText("Enter a description")).toBeHidden();
      await expect(page.getByText("Enter a whole number from 1 to 9999")).toBeVisible();
      await expect(page.getByText("Enter a price up to 999999.99")).toBeVisible();
      await expect(lineAt(page, 1).getByLabel("Quantity")).toHaveAttribute("aria-invalid", "true");

      await page.getByRole("button", { name: "Remove line 1" }).click();
      await submit.click();
      await expect(page.getByText("Add at least one line")).toBeVisible();
      await expect(status).toHaveText("");

      await page.getByRole("button", { name: "Add line" }).click();
      await expect(page.getByText("Add at least one line")).toBeHidden();
      await fillLine(page, 1, "Pens", "4", "2.50");
      await expect(alerts).toHaveCount(0);

      await submit.click();
      await expect(submit).toBeDisabled();
      await expect(status).toHaveText("Invoiced Example Co for $10.00");
      await expect(submit).toBeEnabled();

      await page.getByLabel("Customer").fill("");
      await submit.click();
      await expect(page.getByText("Enter a customer")).toBeVisible();
      await expect(status).toHaveText("");
    });

    test("shows a new line's errors once it is edited or submitted", async ({ page }) => {
      const submit = page.getByRole("button", { name: "Create invoice" });
      const line = lineAt(page, 2);
      const errors = line.getByRole("alert");
      await submit.click();
      await expect(lineAt(page, 1).getByRole("alert")).toHaveCount(2);
      await page.getByRole("button", { name: "Add line" }).click();
      await page.getByLabel("Customer").fill("Example Co");
      await expect(page.getByText("Enter a customer")).toBeHidden();
      // Formisch checks the whole form on every change after a submit.
      await expect(errors).toHaveCount(library === "formisch" ? 2 : 0);

      await line.getByLabel("Description").fill("Pens");
      await line.getByLabel("Description").fill("");
      await expect(line.getByText("Enter a description")).toBeVisible();
      await expect(errors).toHaveCount(library === "formisch" ? 2 : 1);

      await submit.click();
      await expect(line.getByText("Enter a price up to 999999.99")).toBeVisible();
      await expect(errors).toHaveCount(2);
    });
  });
}
