import { signIn } from "../shared/server";

document.getElementById("root").innerHTML = `
  <form novalidate>
    <div>
      <label for="email">Email</label>
      <input id="email" name="email" type="email" autocomplete="username" required aria-describedby="email-error">
      <p id="email-error" role="alert" hidden></p>
    </div>
    <div>
      <label for="password">Password</label>
      <input id="password" name="password" type="password" autocomplete="current-password" required aria-describedby="password-error">
      <p id="password-error" role="alert" hidden></p>
    </div>
    <button type="submit">Sign in</button>
    <p role="status"></p>
  </form>
`;

const form = document.querySelector("form");
const { email, password } = form.elements;
const button = form.querySelector("button");
const status = form.querySelector('[role="status"]');
let submitted = false;

function showError(input, message) {
  const error = document.getElementById(input.id + "-error");
  error.textContent = message;
  error.hidden = !message;
  input.setAttribute("aria-invalid", String(!!message));
}

function validate(input) {
  let message = "";
  if (!input.value) message = "Enter your " + input.name;
  else if (input === email && !/^\S+@\S+\.\S+$/.test(input.value)) message = "Enter a valid email";
  showError(input, message);
  return !message;
}

form.addEventListener("input", (event) => {
  status.textContent = "";
  if (submitted) validate(event.target);
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (button.disabled) return;
  submitted = true;
  status.textContent = "";
  if (![email, password].map(validate).every(Boolean)) return;

  const credentials = Object.fromEntries(new FormData(form));
  button.disabled = true;
  try {
    const { emailError } = await signIn(credentials);
    if (emailError) showError(email, emailError);
    else status.textContent = "Signed in";
  } finally {
    button.disabled = false;
  }
});
