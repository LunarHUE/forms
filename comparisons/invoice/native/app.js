import { createInvoice, formatCents, lineCents, parseCents, parseQuantity } from "../shared/server";

const textField = (id, name, label, attributes = "") => `
  <div>
    <label for="${id}">${label}</label>
    <input id="${id}" name="${name}" required aria-describedby="${id}-error" ${attributes}>
    <p id="${id}-error" role="alert" hidden></p>
  </div>
`;

document.getElementById("root").innerHTML = `
  <form novalidate>
    ${textField("customer", "customer", "Customer")}
    <ol></ol>
    <p id="lines-error" role="alert" hidden></p>
    <button type="button" id="add">Add line</button>
    <p class="total"></p>
    <button type="submit">Create invoice</button>
    <p role="status"></p>
  </form>
`;

const form = document.querySelector("form");
const list = form.querySelector("ol");
const linesError = document.getElementById("lines-error");
const addButton = document.getElementById("add");
const total = form.querySelector(".total");
const submitButton = form.querySelector('[type="submit"]');
const status = form.querySelector('[role="status"]');
let submitted = false;
let nextId = 1;

const quantityError = "Enter a whole number from 1 to 9999";
const priceError = "Enter a price up to 999999.99";
const checks = {
  customer: (value) => (value.trim() ? "" : "Enter a customer"),
  description: (value) => (value.trim() ? "" : "Enter a description"),
  quantity: (value) => (Number.isNaN(parseQuantity(value)) ? quantityError : ""),
  price: (value) => (Number.isNaN(parseCents(value)) ? priceError : ""),
};

function showError(error, message) {
  error.textContent = message;
  error.hidden = !message;
  return !message;
}

function validate(input) {
  const message = checks[input.name](input.value);
  input.setAttribute("aria-invalid", String(!!message));
  return showError(document.getElementById(input.id + "-error"), message);
}

const validateLines = () => showError(linesError, list.children.length ? "" : "Add at least one line");

function readLine(item) {
  const [description, quantity, price] = Array.from(item.querySelectorAll("input"), (input) => input.value);
  return { description, quantity, price };
}

/** Renumbers the lines and recalculates every total. */
function update() {
  let sum = 0;
  Array.from(list.children).forEach((item, index) => {
    const cents = lineCents(readLine(item));
    sum += cents;
    item.querySelector("legend").textContent = `Line ${index + 1}`;
    item.querySelector(".line-total").textContent = `Line total: ${formatCents(cents)}`;
    item.querySelector("button").setAttribute("aria-label", `Remove line ${index + 1}`);
  });
  total.textContent = `Total: ${formatCents(sum)}`;
}

function addLine() {
  const id = `line-${nextId++}`;
  const item = document.createElement("li");
  item.innerHTML = `
    <fieldset>
      <legend></legend>
      ${textField(`${id}-description`, "description", "Description")}
      ${textField(`${id}-quantity`, "quantity", "Quantity", 'inputmode="numeric" value="1"')}
      ${textField(`${id}-price`, "price", "Unit price", 'inputmode="decimal"')}
      <p class="line-total"></p>
      <button type="button">Remove</button>
    </fieldset>
  `;
  item.querySelector("button").addEventListener("click", () => {
    item.remove();
    update();
    if (submitted) validateLines();
    addButton.focus();
  });
  list.append(item);
  update();
}

addLine();

addButton.addEventListener("click", () => {
  addLine();
  if (submitted) validateLines();
});

form.addEventListener("input", (event) => {
  update();
  if (submitted) validate(event.target);
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (submitButton.disabled) return;
  submitted = true;
  status.textContent = "";
  const inputsValid = Array.from(form.querySelectorAll("input"), validate).every(Boolean);
  if (!validateLines() || !inputsValid) return;

  const invoice = {
    customer: form.elements.customer.value,
    lines: Array.from(list.children, readLine).map((line) => ({
      description: line.description,
      quantity: parseQuantity(line.quantity),
      unitCents: parseCents(line.price),
    })),
  };
  submitButton.disabled = true;
  try {
    status.textContent = await createInvoice(invoice);
  } finally {
    submitButton.disabled = false;
  }
});
