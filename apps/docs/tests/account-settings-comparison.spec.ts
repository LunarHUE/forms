import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

const initial = {
  Name: "Ada Lovelace",
  Email: "ada@example.com",
  Street: "12 Example Street",
  City: "London",
  Postcode: "N1 1AA",
};

function controls(page: Page) {
  return {
    field: (label: keyof typeof initial) => page.getByRole("textbox", { name: label, exact: true }),
    save: page.getByRole("button", { name: "Save changes" }),
    reset: page.getByRole("button", { name: "Reset" }),
    status: page.getByRole("status"),
    alerts: page.getByRole("alert"),
    async expectValues(values: Partial<typeof initial>) {
      for (const [label, value] of Object.entries({ ...initial, ...values })) {
        await expect(page.getByRole("textbox", { name: label, exact: true })).toHaveValue(value);
      }
    },
  };
}

for (const library of ["lunarhue", "tanstack", "rhf", "formisch", "native"]) {
  test.describe(`${library} account settings`, () => {
    test.beforeEach(async ({ page }) => {
      await page.goto(`/comparisons/account-settings/${library}/index.html`);
    });

    test("starts clean and tracks edits in both groups", async ({ page }) => {
      const { field, save, reset, status, expectValues } = controls(page);
      await expect(page.getByRole("group", { name: "Profile" }).getByRole("textbox")).toHaveCount(2);
      await expect(page.getByRole("group", { name: "Address" }).getByRole("textbox")).toHaveCount(3);
      await expectValues({});
      await expect(status).toHaveText("");
      await expect(save).toBeDisabled();
      await expect(reset).toBeDisabled();

      await field("City").fill("Paris");
      await expect(status).toHaveText("Unsaved changes");
      await expect(save).toBeEnabled();
      await expect(reset).toBeEnabled();

      // Typing the old value back makes the form clean.
      await field("City").fill("London");
      await expect(status).toHaveText("");
      await expect(save).toBeDisabled();

      await field("Name").fill("Grace Hopper");
      await field("City").fill("Paris");
      await reset.click();
      await expectValues({});
      await expect(status).toHaveText("");
      await expect(reset).toBeDisabled();
    });

    test("refuses invalid values and clears errors on reset", async ({ page }) => {
      const { field, save, reset, status, alerts, expectValues } = controls(page);
      await field("Email").fill("malformed");
      await field("Street").fill("");
      await field("Street").blur();
      await expect(alerts).toHaveCount(0);
      await save.click();
      await expect(page.getByText("Enter a valid email")).toBeVisible();
      await expect(page.getByText("Enter your street")).toBeVisible();
      await expect(field("Street")).toHaveAttribute("aria-invalid", "true");
      await expect(field("Street")).toHaveAccessibleDescription("Enter your street");
      await expect(alerts).toHaveCount(2);
      await expect(status).toHaveText("Unsaved changes");

      // After a failed submit, errors follow each change.
      await field("Email").fill("");
      await expect(page.getByText("Enter your email")).toBeVisible();
      await field("Street").fill("1 Test Road");
      await expect(alerts).toHaveCount(1);

      await reset.click();
      await expect(alerts).toHaveCount(0);
      await expectValues({});
      await expect(status).toHaveText("");
    });

    test("makes saved values the baseline for dirty and reset", async ({ page }) => {
      const { field, save, reset, status, alerts, expectValues } = controls(page);
      const saved = { Name: "Grace Hopper", City: "Paris" };
      await field("Name").fill(saved.Name);
      await field("City").fill(saved.City);
      await save.click();
      await expect(save).toBeDisabled();
      await expect(reset).toBeDisabled();
      await expect(status).toHaveText("Saved");
      await expectValues(saved);
      await expect(save).toBeDisabled();

      // LunarHUE already shows the error here. The others wait for the submit.
      await field("Postcode").fill("");
      await expect(status).toHaveText("Unsaved changes");
      await save.click();
      await expect(page.getByText("Enter your postcode")).toBeVisible();

      // The first values are an edit now.
      await field("City").fill("London");
      await reset.click();
      await expectValues(saved);
      await expect(alerts).toHaveCount(0);
      await expect(status).toHaveText("");

      await field("Postcode").fill("75001");
      await field("Postcode").press("Enter");
      await expect(status).toHaveText("Saved");
      await field("Name").fill("Someone else");
      await reset.click();
      await expectValues({ ...saved, Postcode: "75001" });
    });

    test("keeps edits made during a save", async ({ page }) => {
      const { field, save, reset, status, expectValues } = controls(page);
      await field("City").fill("Paris");
      await save.click();
      await expect(save).toBeDisabled();
      await field("Name").fill("Grace Hopper");
      await field("City").fill("Rome");
      // The edits have to land before the mock server answers.
      await expect(save).toBeDisabled();
      await expect(save).toBeEnabled();
      await expect(status).toHaveText("Unsaved changes");
      await expectValues({ Name: "Grace Hopper", City: "Rome" });

      await reset.click();
      await expectValues({ City: "Paris" });
      await expect(save).toBeDisabled();
    });
  });
}
