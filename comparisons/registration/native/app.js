import { isUsernameTaken, register } from "../shared/server";

document.getElementById("root").innerHTML = `
  <form novalidate>
    <div>
      <label for="username">Username</label>
      <input id="username" name="username" autocomplete="username" required aria-describedby="username-error">
      <p id="username-error" role="alert" hidden></p>
      <p class="hint" aria-live="polite"></p>
    </div>
    <div>
      <label for="password">Password</label>
      <input id="password" name="password" type="password" autocomplete="new-password" required aria-describedby="password-error">
      <p id="password-error" role="alert" hidden></p>
    </div>
    <div>
      <label for="confirm">Confirm password</label>
      <input id="confirm" name="confirm" type="password" autocomplete="new-password" required aria-describedby="confirm-error">
      <p id="confirm-error" role="alert" hidden></p>
    </div>
    <button type="submit">Create account</button>
    <p role="status"></p>
  </form>
`;

const form = document.querySelector("form");
const { username, password, confirm } = form.elements;
const button = form.querySelector("button");
const hint = form.querySelector(".hint");
const status = form.querySelector('[role="status"]');
let latestCheck = 0;

function showError(input, message) {
  const error = document.getElementById(input.id + "-error");
  error.textContent = message;
  error.hidden = !message;
  input.setAttribute("aria-invalid", String(!!message));
}

function validate(input) {
  let message = "";
  if (input === username && input.value.length < 3) message = "Use at least 3 characters";
  if (input === password && input.value.length < 8) message = "Use at least 8 characters";
  if (input === confirm && !input.value) message = "Confirm your password";
  else if (input === confirm && input.value !== password.value) message = "Passwords don't match";
  showError(input, message);
  return !message;
}

/** Tells whether the username is free. An edit during the check makes it false and leaves the page alone. */
async function checkAvailability(delay) {
  const check = ++latestCheck;
  hint.textContent = "Checking availability...";
  await new Promise((resolve) => setTimeout(resolve, delay));
  if (check !== latestCheck) return false;
  const taken = await isUsernameTaken(username.value);
  if (check !== latestCheck) return false;
  hint.textContent = "";
  showError(username, taken ? "That username is taken" : "");
  return !taken;
}

form.addEventListener("input", ({ target }) => {
  status.textContent = "";
  const valid = validate(target);
  if (target === password && confirm.value) validate(confirm);
  if (target === username) {
    latestCheck++;
    hint.textContent = "";
    if (valid) void checkAvailability(300);
  }
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (button.disabled) return;
  status.textContent = "";
  if (![username, password, confirm].map(validate).every(Boolean)) return;

  button.disabled = true;
  try {
    if (!(await checkAvailability(0))) return;
    const { usernameError } = await register({ username: username.value, password: password.value });
    if (usernameError) showError(username, usernameError);
    else status.textContent = "Account created";
  } finally {
    button.disabled = false;
  }
});
