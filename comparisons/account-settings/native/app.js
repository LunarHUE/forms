import { account, saveAccount } from "../shared/server";

const textField = (name, label, autocomplete, type = "text") => `
  <div>
    <label for="${name}">${label}</label>
    <input id="${name}" name="${name}" type="${type}" autocomplete="${autocomplete}" required aria-describedby="${name}-error">
    <p id="${name}-error" role="alert" hidden></p>
  </div>
`;

document.getElementById("root").innerHTML = `
  <form novalidate>
    <fieldset>
      <legend>Profile</legend>
      ${textField("profile.name", "Name", "name")}
      ${textField("profile.email", "Email", "email", "email")}
    </fieldset>
    <fieldset>
      <legend>Address</legend>
      ${textField("address.street", "Street", "address-line1")}
      ${textField("address.city", "City", "address-level2")}
      ${textField("address.postcode", "Postcode", "postal-code")}
    </fieldset>
    <div class="actions">
      <button type="submit">Save changes</button>
      <button type="button">Reset</button>
    </div>
    <p role="status"></p>
  </form>
`;

const form = document.querySelector("form");
const inputs = [...form.querySelectorAll("input")];
const [saveButton, resetButton] = form.querySelectorAll("button");
const status = form.querySelector('[role="status"]');
let submitted = false;
let saving = false;
let saved = false;

// An input's defaultValue is the baseline. form.reset() goes back to it.
function setBaseline(values) {
  for (const input of inputs) {
    const [group, key] = input.name.split(".");
    input.defaultValue = values[group][key];
  }
}

function readValues() {
  const values = { profile: {}, address: {} };
  for (const input of inputs) {
    const [group, key] = input.name.split(".");
    values[group][key] = input.value;
  }
  return values;
}

function showError(input, message) {
  const error = document.getElementById(input.id + "-error");
  error.textContent = message;
  error.hidden = !message;
  input.setAttribute("aria-invalid", String(!!message));
}

function validate(input) {
  let message = "";
  if (!input.value) message = "Enter your " + input.name.split(".")[1];
  else if (input.type === "email" && !/^\S+@\S+\.\S+$/.test(input.value)) message = "Enter a valid email";
  showError(input, message);
  return !message;
}

function update() {
  const dirty = inputs.some((input) => input.value !== input.defaultValue);
  saveButton.disabled = resetButton.disabled = !dirty || saving;
  const message = dirty ? "Unsaved changes" : saved ? "Saved" : "";
  // Writing the same text again could make a screen reader repeat it.
  if (status.textContent !== message) status.textContent = message;
}

function clearErrors() {
  submitted = false;
  for (const input of inputs) showError(input, "");
}

form.addEventListener("input", (event) => {
  if (submitted) validate(event.target);
  update();
});

resetButton.addEventListener("click", () => {
  form.reset();
  clearErrors();
  saved = false;
  update();
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (saveButton.disabled) return;
  submitted = true;
  if (!inputs.map(validate).every(Boolean)) return;

  const values = readValues();
  saving = true;
  update();
  try {
    await saveAccount(values);
    // Edits made during the save stay, and are dirty against what was sent.
    setBaseline(values);
    clearErrors();
    saved = true;
  } finally {
    saving = false;
    update();
  }
});

setBaseline(account);
update();
