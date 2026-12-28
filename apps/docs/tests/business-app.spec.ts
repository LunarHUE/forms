import type { Locator, Page } from "@playwright/test";

import { expect, test } from "./fixtures";

// The app keeps its data in memory, so a full load starts again from the seed
// data. Tests move between pages with the app's own links to keep what they saved.

const main = (page: Page) => page.getByRole("main");
const textbox = (scope: Locator, name: RegExp) => scope.getByRole("textbox", { name });
const select = (scope: Locator, name: RegExp) => scope.getByRole("combobox", { name });

/**
 * How the tests find each control. The implementations write their own labels, so
 * these accept natural wordings. All three libraries go through the same ones.
 */
const loginForm = (page: Page) => ({
  email: textbox(main(page), /email/i),
  // A password input has no role.
  password: main(page).getByLabel(/^password/i),
  submit: main(page).getByRole("button", { name: /^sign in$/i }),
});

const accountForm = (page: Page) => ({
  name: textbox(main(page), /name/i),
  email: textbox(main(page), /email/i),
  jobTitle: textbox(main(page), /job title/i),
  digest: main(page).getByRole("combobox"),
  paymentAlerts: main(page).getByRole("checkbox"),
});

const addressFields = (page: Page) => ({
  line1: textbox(main(page), /^(?!.*(line 2|email)).*(street|address)/i),
  line2: textbox(main(page), /line 2|apartment|suite|unit/i),
  city: textbox(main(page), /city/i),
  region: textbox(main(page), /state|region/i),
  postcode: textbox(main(page), /post(al )?code|zip/i),
  country: select(main(page), /country/i),
});

const customerForm = (page: Page) => ({
  name: textbox(main(page), /^(?!.*(contact|email)).*(name|company|customer|business)/i),
  contact: textbox(main(page), /contact/i),
  email: textbox(main(page), /email/i),
  terms: select(main(page), /terms/i),
  ...addressFields(page),
});

const productForm = (page: Page) => ({
  name: textbox(main(page), /name/i),
  sku: textbox(main(page), /sku/i),
  description: textbox(main(page), /description/i),
  unit: select(main(page), /unit/i),
  price: textbox(main(page), /price/i),
});

const documentForm = (page: Page) => ({
  customer: select(main(page), /customer/i),
  title: textbox(main(page), /title/i),
  // Date inputs have no role.
  issueDate: main(page).getByLabel(/issue/i),
  dueDate: main(page).getByLabel(/due/i),
  validUntil: main(page).getByLabel(/valid|expir/i),
  taxRate: select(main(page), /tax/i),
  notes: textbox(main(page), /notes/i),
  addLine: main(page).getByRole("button", { name: "Add line" }),
  lines: main(page).getByRole("group", { name: /^Line \d+$/ }),
  linesError: main(page).getByRole("region", { name: "Line items" }).getByRole("alert"),
});

const lineAt = (page: Page, number: number) => {
  const line = main(page).getByRole("group", { name: `Line ${number}`, exact: true });
  return {
    product: select(line, /product/i),
    description: textbox(line, /description/i),
    quantity: textbox(line, /quantity/i),
    price: textbox(line, /price/i),
    // The whole paragraph. The text locator would stop at the hidden "Amount:" label inside it.
    amount: line.locator("p.amount"),
    remove: line.getByRole("button", { name: `Remove line ${number}`, exact: true }),
  };
};

const companyForm = (page: Page) => ({
  name: textbox(main(page), /^(?!.*account).*name/i),
  email: textbox(main(page), /email/i),
  ...addressFields(page),
  taxRegistered: main(page).getByRole("checkbox"),
  taxNumber: textbox(main(page), /(tax|vat).*number/i),
  payment: select(main(page), /pa(y|id)/i),
  accountName: textbox(main(page), /account.*name|name.*account|account holder/i),
  accountNumber: textbox(main(page), /account number/i),
  paymentUrl: textbox(main(page), /link|url/i),
});

const saveButton = (page: Page) => main(page).getByRole("button", { name: /^save/i });
const createButton = (page: Page) => main(page).getByRole("button", { name: /^(create|save|add (customer|product))/i });
const resetButton = (page: Page) => main(page).getByRole("button", { name: "Reset", exact: true });
// The loading message is a status too.
const notice = (page: Page) => page.getByRole("status").filter({ hasNotText: "Loading…" });

async function open(page: Page, library: string, route: string, title: string) {
  await page.goto(`/comparisons/business-app/${library}/index.html#/${route}`);
  await expect(page.getByRole("heading", { level: 1, name: title, exact: true })).toBeVisible();
}

/** Follows a sidebar link, which keeps the data in memory. */
async function visit(page: Page, title: string) {
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: title, exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: title, exact: true })).toBeFocused();
}

/** The field is invalid, and its message is tied to it. */
async function expectError(field: Locator, message: string) {
  await expect(field).toHaveAttribute("aria-invalid", "true");
  // A hint may come first, and the field shows only its first error.
  await expect(field).toHaveAccessibleDescription(new RegExp(`${message.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`));
}

async function expectValid(field: Locator) {
  await expect(field).not.toHaveAttribute("aria-invalid", "true");
}

/** Focuses the field and leaves it with the keyboard, without changing it. */
async function tabThrough(field: Locator) {
  await field.focus();
  await field.press("Tab");
  await expect(field).not.toBeFocused();
}

async function expectDirty(page: Page) {
  await expect(resetButton(page)).toBeEnabled();
  await expect(main(page).getByText("Unsaved changes")).toBeVisible();
}

async function expectClean(page: Page) {
  await expect(resetButton(page)).toBeDisabled();
  await expect(main(page).getByText("Unsaved changes")).toHaveCount(0);
}

async function expectTotals(page: Page, amounts: { subtotal: string; tax: string; total: string }) {
  const row = (label: RegExp) => main(page).locator("dl > div").filter({ hasText: label }).getByRole("definition");
  await expect(row(/^Subtotal/)).toHaveText(amounts.subtotal);
  await expect(row(/^Tax at/)).toHaveText(amounts.tax);
  await expect(row(/^Total/)).toHaveText(amounts.total);
}

for (const library of ["lunarhue", "tanstack", "rhf"]) {
  test.describe(`${library} business app`, () => {
    test("signs in, then shows account changes in the sidebar", async ({ page }) => {
      await open(page, library, "login", "Sign in");
      const login = loginForm(page);
      await expectValid(login.email);
      await login.submit.click();
      await expectError(login.email, "Enter an email");
      await expectError(login.password, "Enter your password");
      await expect(login.email).toBeFocused();

      // After the first submit, errors follow what is typed.
      await login.email.fill("locked@");
      await expectError(login.email, "Enter a valid email");
      await login.email.fill("locked@example.com");
      await expectValid(login.email);
      await login.password.fill("any password");
      await login.submit.click();
      await expect(main(page).getByRole("alert")).toHaveText("This account is locked. Ask an owner to unlock it.");
      // Only the server knows this, so checking the fields again on blur can't clear it.
      await tabThrough(login.email);
      await tabThrough(login.password);
      await expect(main(page).getByRole("alert")).toHaveText("This account is locked. Ask an owner to unlock it.");
      await expect(page).toHaveURL(/#\/login$/);

      await login.email.fill("maya@example.com");
      await login.submit.click();
      await expect(page.getByRole("heading", { level: 1, name: "Overview" })).toBeVisible();
      await expect(page).toHaveURL(/#\/$/);
      await expect(page.getByText("maya@example.com")).toBeVisible();
      // Every form but this one.
      await expect(main(page).getByRole("link")).toHaveText([
        "Your account", "New customer", "Edit customer", "New product", "New invoice", "New quote", "Company settings",
      ]);

      await visit(page, "Your account");
      await accountForm(page).name.fill("Maya Lindqvist");
      await saveButton(page).click();
      await expect(notice(page)).toHaveText("Account saved");
      await expect(page.getByText("Maya Lindqvist")).toBeVisible();
      await expect(page.getByText("maya@harbourfinch.example")).toBeVisible();
    });

    test("resets the account to the last save", async ({ page }) => {
      await page.clock.install();
      await open(page, library, "account", "Your account");
      const account = accountForm(page);
      await expect(account.name).toHaveValue("Maya Okafor");
      await expect(account.digest).toHaveValue("weekly");
      await expect(account.paymentAlerts).toBeChecked();
      await expectClean(page);

      await account.name.fill("");
      await account.digest.selectOption({ label: "Never" });
      await account.paymentAlerts.uncheck();
      await expectDirty(page);
      await expectValid(account.name);
      await saveButton(page).click();
      await expectError(account.name, "Enter your name");
      await expect(account.name).toBeFocused();
      await expect(notice(page)).toBeEmpty();

      await resetButton(page).click();
      await expect(account.name).toHaveValue("Maya Okafor");
      await expectValid(account.name);
      await expect(account.digest).toHaveValue("weekly");
      await expect(account.paymentAlerts).toBeChecked();
      await expectClean(page);

      await account.jobTitle.fill("Finance lead");
      await account.digest.selectOption({ label: "Every day" });
      await account.paymentAlerts.uncheck();
      // A stopped clock holds the mock request open, so the pending state can't be missed.
      await page.clock.pauseAt(new Date(Date.now() + 60_000));
      await saveButton(page).click();
      await expect(main(page).getByRole("button", { name: "Saving…" })).toBeDisabled();
      await expect(resetButton(page)).toBeDisabled();
      await expect(notice(page)).toBeEmpty();
      await page.clock.resume();
      await page.clock.runFor(1_000);
      await expect(notice(page)).toHaveText("Account saved");
      await expect(saveButton(page)).toBeEnabled();
      await expect(account.jobTitle).toHaveValue("Finance lead");
      await expectClean(page);

      await account.jobTitle.fill("Something else");
      await account.paymentAlerts.check();
      await expectDirty(page);
      await resetButton(page).click();
      await expect(account.jobTitle).toHaveValue("Finance lead");
      await expect(account.paymentAlerts).not.toBeChecked();
      await expectClean(page);

      await visit(page, "New product");
      await visit(page, "Your account");
      await expect(account.jobTitle).toHaveValue("Finance lead");
      await expect(account.digest).toHaveValue("daily");
      await expect(account.paymentAlerts).not.toBeChecked();
    });

    test("keeps an account edit made during a save", async ({ page }) => {
      await page.clock.install();
      await open(page, library, "account", "Your account");
      const account = accountForm(page);
      await expect(account.jobTitle).toHaveValue("Bookkeeper");
      // The server trims this, which tells its value apart from the one submitted.
      await account.jobTitle.fill("Finance lead  ");
      await account.digest.selectOption({ label: "Never" });

      // The request can't finish until the clock moves again.
      await page.clock.pauseAt(new Date(Date.now() + 60_000));
      await saveButton(page).click();
      await expect(main(page).getByRole("button", { name: "Saving…" })).toBeDisabled();
      await account.jobTitle.fill("Controller");
      await expect(notice(page)).toBeEmpty();
      await page.clock.resume();
      await page.clock.runFor(1_000);

      await expect(notice(page)).toHaveText("Account saved");
      await expect(saveButton(page)).toBeEnabled();
      await expect(account.jobTitle).toHaveValue("Controller");
      await expectDirty(page);
      await resetButton(page).click();
      await expect(account.jobTitle).toHaveValue("Finance lead");
      await expect(account.digest).toHaveValue("never");
      await expectClean(page);
    });

    test("creates a customer that other pages can use", async ({ page }) => {
      await open(page, library, "create-customer", "New customer");
      const customer = customerForm(page);
      await createButton(page).click();
      await expectError(customer.name, "Enter a company or person");
      await expect(customer.name).toBeFocused();
      await expectError(customer.email, "Enter an email");
      await expectError(customer.line1, "Enter a street address");
      await expectError(customer.city, "Enter a city");
      await expectError(customer.region, "Enter a state or region");
      await expectError(customer.postcode, "Enter a postcode");
      await expectValid(customer.contact);
      await expectValid(customer.line2);

      await customer.name.fill("Fernhill Dental");
      await expectValid(customer.name);
      await customer.email.fill("hello@northlight.example");
      await customer.terms.selectOption({ label: "14 days" });
      await customer.line1.fill("5 Fern Hill");
      await customer.city.fill("Toronto");
      await customer.region.fill("Ontario");
      await customer.postcode.fill("M5V 2T6");
      await customer.country.selectOption({ label: "Canada" });
      await createButton(page).click();
      await expectError(customer.email, "Another customer uses this email");
      await expect(notice(page)).toBeEmpty();
      await expect(customer.name).toHaveValue("Fernhill Dental");

      await customer.email.fill("desk@fernhill.example");
      await expectValid(customer.email);
      await createButton(page).click();
      await expect(notice(page)).toHaveText("Customer created");
      await expect(page).toHaveURL(/#\/create-customer$/);
      for (const field of [customer.name, customer.email, customer.line1, customer.city, customer.region, customer.postcode]) {
        await expect(field).toHaveValue("");
        await expectValid(field);
      }
      await expect(customer.terms).toHaveValue("30");
      await expect(customer.country).toHaveValue("US");

      await visit(page, "New invoice");
      await expect(notice(page)).toBeEmpty();
      await documentForm(page).customer.selectOption({ label: "Fernhill Dental" });

      await visit(page, "Edit customer");
      await main(page).getByRole("link", { name: "Fernhill Dental" }).click();
      await expect(customer.email).toHaveValue("desk@fernhill.example");
      await expect(customer.terms).toHaveValue("14");
      await expect(customer.region).toHaveValue("Ontario");
      await expect(customer.country).toHaveValue("CA");
    });

    test("edits one customer without touching the other", async ({ page }) => {
      await open(page, library, "edit-customer/cus_2", "Edit customer");
      const customer = customerForm(page);
      await expect(customer.name).toHaveValue("Northlight Studio");
      await expect(customer.line2).toHaveValue("Unit 4");
      await expect(customer.country).toHaveValue("GB");
      await expectClean(page);

      await customer.city.fill("Bath");
      await expectDirty(page);
      await resetButton(page).click();
      await expect(customer.city).toHaveValue("Bristol");
      await expectClean(page);

      // The server compares emails without case, and a refusal keeps the edits.
      await customer.email.fill("Accounts@alderstreet.example");
      await saveButton(page).click();
      await expectError(customer.email, "Another customer uses this email");
      await expect(notice(page)).toBeEmpty();
      await expectDirty(page);
      await customer.email.fill("studio@northlight.example");
      await expectValid(customer.email);

      await customer.name.fill("Northlight Film  ");
      await customer.city.fill("Bath");
      await saveButton(page).click();
      await expect(notice(page)).toHaveText("Customer saved");
      await expect(page).toHaveURL(/#\/edit-customer\/cus_2$/);
      // The form takes what the server saved, which is trimmed.
      await expect(customer.name).toHaveValue("Northlight Film");
      await expectClean(page);
      await customer.city.fill("Wells");
      await resetButton(page).click();
      await expect(customer.city).toHaveValue("Bath");

      await main(page).getByRole("link", { name: "Alder Street Bakery" }).click();
      await expect(customer.name).toHaveValue("Alder Street Bakery");
      await expect(customer.email).toHaveValue("accounts@alderstreet.example");
      await expect(customer.city).toHaveValue("Portland");
      await expectClean(page);
      await main(page).getByRole("link", { name: "Northlight Film" }).click();
      await expect(customer.name).toHaveValue("Northlight Film");
      await expect(customer.email).toHaveValue("studio@northlight.example");
      await expect(customer.city).toHaveValue("Bath");
    });

    test("creates a product, then quotes it", async ({ page }) => {
      await open(page, library, "product", "New product");
      const product = productForm(page);
      await createButton(page).click();
      await expectError(product.name, "Enter a product name");
      await expect(product.name).toBeFocused();
      await expectError(product.sku, "Enter a SKU");
      await expectError(product.price, "Enter a price up to 999999.99");

      await product.name.fill("Pine stool");
      await product.sku.fill("stool");
      await expectError(product.sku, "Use capital letters, numbers and dashes");
      await product.price.fill("42.505");
      await expectError(product.price, "Enter a price up to 999999.99");
      await product.price.fill("42.5");
      await expectValid(product.price);
      await product.unit.selectOption({ label: "Metre" });
      await product.sku.fill("SHELF-OAK");
      await createButton(page).click();
      await expectError(product.sku, "Another product uses this SKU");
      await tabThrough(product.sku);
      await expectError(product.sku, "Another product uses this SKU");
      await expect(notice(page)).toBeEmpty();

      await product.sku.fill("STOOL-PINE");
      await expectValid(product.sku);
      await createButton(page).click();
      await expect(notice(page)).toHaveText("Product created");
      await expect(page).toHaveURL(/#\/product$/);
      for (const field of [product.name, product.sku, product.description, product.price]) {
        await expect(field).toHaveValue("");
        await expectValid(field);
      }
      await expect(product.unit).toHaveValue("each");

      await visit(page, "New quote");
      const quote = documentForm(page);
      const line = lineAt(page, 1);
      const validUntil = await quote.validUntil.inputValue();
      await createButton(page).click();
      await expectError(quote.customer, "Choose a customer");
      await expectError(quote.title, "Enter a title");
      await expectError(line.description, "Enter a description");

      await quote.customer.selectOption({ label: "Northlight Studio" });
      await quote.title.fill("Studio seating");
      await line.product.selectOption({ label: "Pine stool" });
      await expect(line.description).toHaveValue("Pine stool");
      await expect(line.price).toHaveValue("42.50");
      await expectValid(line.description);
      await expectValid(line.price);
      await line.quantity.fill("4");
      await quote.taxRate.selectOption({ label: "5%" });
      await expectTotals(page, { subtotal: "$170.00", tax: "$8.50", total: "$178.50" });

      // An invoice may be due on its issue date, but a quote has to outlast it.
      await quote.validUntil.fill(await quote.issueDate.inputValue());
      await createButton(page).click();
      await expectError(quote.validUntil, "The quote must be valid past its issue date");
      await expect(notice(page)).toBeEmpty();
      await quote.validUntil.fill(validUntil);
      await expectValid(quote.validUntil);
      await createButton(page).click();
      await expect(notice(page)).toHaveText("Quote QUO-208 created for $178.50");
      await expect(page).toHaveURL(/#\/quote$/);
      await expect(quote.customer).toHaveValue("");
      await expect(quote.title).toHaveValue("");
      await expect(quote.validUntil).toHaveValue(validUntil);
      await expect(quote.lines).toHaveCount(1);
      await expect(line.description).toHaveValue("");
      await expectTotals(page, { subtotal: "$0.00", tax: "$0.00", total: "$0.00" });
    });

    test("adds up invoice lines as they change", async ({ page }) => {
      await open(page, library, "invoice", "New invoice");
      const invoice = documentForm(page);
      const [first, second, third] = [lineAt(page, 1), lineAt(page, 2), lineAt(page, 3)];
      await expect(invoice.lines).toHaveCount(1);
      await expect(first.quantity).toHaveValue("1");
      await expectTotals(page, { subtotal: "$0.00", tax: "$0.00", total: "$0.00" });

      // A product fills in the description and price and leaves the quantity alone.
      await first.quantity.fill("3");
      await first.product.selectOption({ label: "Oak shelf" });
      await expect(first.description).toHaveValue("Oak shelf");
      await expect(first.price).toHaveValue("85.00");
      await expect(first.quantity).toHaveValue("3");
      await expect(first.amount).toHaveText("Amount: $255.00");
      await invoice.addLine.click();
      await second.product.selectOption({ label: "Skirting board" });
      await invoice.addLine.click();
      await third.description.fill("Delivery");
      await third.price.fill("0.10");
      await third.quantity.fill("3");
      await invoice.taxRate.selectOption({ label: "20%" });
      await expectTotals(page, { subtotal: "$267.29", tax: "$53.46", total: "$320.75" });

      // Going back to a custom line keeps the text, which stays editable.
      await first.product.selectOption({ label: "Custom line" });
      await expect(first.description).toHaveValue("Oak shelf");
      await expect(first.price).toHaveValue("85.00");
      await first.description.fill("Oak shelf, sanded");
      await first.quantity.fill("1.5");
      await expect(first.amount).toHaveText("Amount: $0.00");
      await expectTotals(page, { subtotal: "$12.29", tax: "$2.46", total: "$14.75" });
      await first.quantity.fill("2");

      await second.remove.click();
      await expect(invoice.addLine).toBeFocused();
      await expect(invoice.lines).toHaveCount(2);
      await expect(first.description).toHaveValue("Oak shelf, sanded");
      await expect(second.description).toHaveValue("Delivery");
      await expect(second.quantity).toHaveValue("3");
      await expect(second.product).toHaveValue("");
      await expectTotals(page, { subtotal: "$170.30", tax: "$34.06", total: "$204.36" });

      // The line that moved up still edits its own values.
      await second.price.fill("1");
      await expect(second.amount).toHaveText("Amount: $3.00");
      await expect(first.amount).toHaveText("Amount: $170.00");
      await expectTotals(page, { subtotal: "$173.00", tax: "$34.60", total: "$207.60" });
    });

    test("refuses an invoice without lines, then creates it", async ({ page }) => {
      await open(page, library, "invoice", "New invoice");
      const invoice = documentForm(page);
      const line = lineAt(page, 1);
      const issueDate = await invoice.issueDate.inputValue();
      const dueDate = await invoice.dueDate.inputValue();
      await line.description.fill("Dropped");
      await line.remove.click();
      await expect(invoice.lines).toHaveCount(0);
      await expect(invoice.linesError).toHaveCount(0);
      await invoice.dueDate.fill("2020-01-01");
      await createButton(page).click();
      await expectError(invoice.customer, "Choose a customer");
      await expect(invoice.customer).toBeFocused();
      await expectError(invoice.dueDate, "The due date can't be before the issue date");
      await expect(invoice.linesError).toHaveText("Add at least one line");
      await expect(notice(page)).toBeEmpty();

      await invoice.addLine.click();
      await expect(invoice.linesError).toHaveCount(0);
      await expect(line.description).toHaveValue("");
      await expect(line.quantity).toHaveValue("1");
      // Nobody has reached the new line yet, so it doesn't open with an error.
      await expectValid(line.description);
      await expect(main(page).getByText("Enter a description")).toHaveCount(0);
      await invoice.customer.selectOption({ label: "Alder Street Bakery" });
      await invoice.dueDate.fill(issueDate);
      await expectValid(invoice.dueDate);
      await line.product.selectOption({ label: "Fitting and installation" });
      await line.quantity.fill("0");
      await createButton(page).click();
      await expectError(line.quantity, "Enter a whole number from 1 to 9999");
      await expect(line.quantity).toBeFocused();
      await line.quantity.fill("2");
      await expectValid(line.quantity);
      await invoice.taxRate.selectOption({ label: "20%" });
      await invoice.notes.fill("Paid by transfer");
      await createButton(page).click();
      await expect(notice(page)).toHaveText("Invoice INV-1042 created for $150.00");
      await expect(page).toHaveURL(/#\/invoice$/);

      await expect(invoice.customer).toHaveValue("");
      await expect(invoice.dueDate).toHaveValue(dueDate);
      await expect(invoice.taxRate).toHaveValue("0");
      await expect(invoice.notes).toHaveValue("");
      await expect(invoice.lines).toHaveCount(1);
      await expect(line.product).toHaveValue("");
      await expect(line.description).toHaveValue("");
      await expect(line.quantity).toHaveValue("1");
      await expect(line.price).toHaveValue("");
      await expectValid(invoice.customer);
      await expectValid(line.description);
      await expectTotals(page, { subtotal: "$0.00", tax: "$0.00", total: "$0.00" });
    });

    test("shows a new line's errors once it is edited or submitted", async ({ page }) => {
      await open(page, library, "invoice", "New invoice");
      const invoice = documentForm(page);
      const [first, second, third] = [lineAt(page, 1), lineAt(page, 2), lineAt(page, 3)];
      await createButton(page).click();
      await expectError(first.description, "Enter a description");
      await expectError(first.price, "Enter a price up to 999999.99");

      await invoice.addLine.click();
      await expect(invoice.lines).toHaveCount(2);
      // Neither the new line nor an edit elsewhere shows its errors, and the first line keeps its own.
      await invoice.customer.selectOption({ label: "Alder Street Bakery" });
      await expectValid(invoice.customer);
      await expectValid(second.description);
      await expectValid(second.price);
      await expectError(first.description, "Enter a description");

      // An edit shows the error of that field alone.
      await second.description.fill("Delivery");
      await second.description.fill("");
      await expectError(second.description, "Enter a description");
      await expectValid(second.price);

      // The product fills in both fields, which clears the error.
      await second.product.selectOption({ label: "Oak shelf" });
      await expectValid(second.description);
      await expectValid(second.price);

      // The next submit shows what an untouched line still lacks. The filled one stays clean.
      await invoice.addLine.click();
      await expectValid(third.description);
      await createButton(page).click();
      await expect(first.description).toBeFocused();
      await expectError(third.description, "Enter a description");
      await expectError(third.price, "Enter a price up to 999999.99");
      await expectValid(second.description);
      await expect(notice(page)).toBeEmpty();
    });

    test("keeps hidden company values until they are saved", async ({ page }) => {
      await open(page, library, "company", "Company settings");
      const company = companyForm(page);
      await expect(company.name).toHaveValue("Harbour & Finch Ltd");
      await expect(company.line1).toHaveValue("2 Harbour Lane");
      await expect(company.accountNumber).toHaveValue("10482297");
      await expect(company.taxNumber).toHaveCount(0);
      await expect(company.paymentUrl).toHaveCount(0);
      await expectClean(page);

      await company.taxRegistered.check();
      await company.accountNumber.fill("12");
      await saveButton(page).click();
      await expectError(company.taxNumber, "Enter your tax number");
      await expect(company.taxNumber).toBeFocused();
      await expectError(company.accountNumber, "Enter 6 to 12 digits");

      await company.taxNumber.fill("TX-4471");
      await company.taxRegistered.uncheck();
      await expect(company.taxNumber).toHaveCount(0);
      await company.taxRegistered.check();
      await expect(company.taxNumber).toHaveValue("TX-4471");

      await company.payment.selectOption({ label: "Online payment link" });
      await expect(company.accountName).toHaveCount(0);
      await expect(company.accountNumber).toHaveCount(0);
      await company.paymentUrl.fill("http://pay.example");
      await company.payment.selectOption({ label: "Bank transfer" });
      await expect(company.paymentUrl).toHaveCount(0);
      await expect(company.accountName).toHaveValue("Harbour & Finch Ltd");
      await expect(company.accountNumber).toHaveValue("12");
      await company.payment.selectOption({ label: "Online payment link" });
      await expect(company.paymentUrl).toHaveValue("http://pay.example");
      await saveButton(page).click();
      await expectError(company.paymentUrl, "Enter a link that starts with https://");
      await expect(notice(page)).toBeEmpty();

      // The bank number is still too short, but it is hidden, so it can't block the save.
      await company.paymentUrl.fill("https://pay.example/harbour");
      await company.city.fill("Tacoma");
      await company.taxRegistered.uncheck();
      await saveButton(page).click();
      await expect(notice(page)).toHaveText("Company settings saved");
      await expectClean(page);

      // The server cleared what was hidden, and the form now starts from that.
      await company.taxRegistered.check();
      await expect(company.taxNumber).toHaveValue("");
      await company.payment.selectOption({ label: "Bank transfer" });
      await expect(company.accountName).toHaveValue("");
      await expect(company.accountNumber).toHaveValue("");
      await expectDirty(page);
      await resetButton(page).click();
      await expect(company.taxRegistered).not.toBeChecked();
      await expect(company.paymentUrl).toHaveValue("https://pay.example/harbour");
      await expect(company.city).toHaveValue("Tacoma");
      await expectClean(page);

      await visit(page, "Your account");
      await visit(page, "Company settings");
      await expect(company.city).toHaveValue("Tacoma");
      await expect(company.payment).toHaveValue("link");
      await expect(company.paymentUrl).toHaveValue("https://pay.example/harbour");
    });

    test("checks company fields as they appear after a failed save", async ({ page }) => {
      await open(page, library, "company", "Company settings");
      const company = companyForm(page);
      await company.accountNumber.fill("12");
      await saveButton(page).click();
      await expectError(company.accountNumber, "Enter 6 to 12 digits");

      // Neither new field has been typed in, left or submitted yet.
      await company.taxRegistered.check();
      await expectError(company.taxNumber, "Enter your tax number");
      await company.payment.selectOption({ label: "Online payment link" });
      await expectError(company.paymentUrl, "Enter a link that starts with https://");
      await expectError(company.taxNumber, "Enter your tax number");
      await expect(notice(page)).toBeEmpty();

      await company.taxNumber.fill("TX-4471");
      await expectValid(company.taxNumber);
      await company.paymentUrl.fill("https://pay.example/harbour");
      await expectValid(company.paymentUrl);
      await saveButton(page).click();
      await expect(notice(page)).toHaveText("Company settings saved");
      await expectClean(page);
    });
  });
}
