// Read uncontrolled inputs from FormData on submit, without a form definition.
import { checkbox, handleFormData, parseForm, text } from "@lunarhue/forms-core/native";
import { createSignal } from "solid-js";

const parseLogin = parseForm({ email: text(), password: text(), remember: checkbox() });

export default function Login() {
  const [message, setMessage] = createSignal("");

  async function login(values: ReturnType<typeof parseLogin>) {
    setMessage("");
    try {
      const response = await fetch("/api/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(values),
      });
      setMessage(response.ok ? "Signed in." : "Check your email and password.");
    } catch {
      setMessage("Could not reach the server.");
    }
  }

  // With method="post", a submit before the JavaScript loads keeps the password out of the URL.
  return (
    <form method="post" action="/login" onSubmit={handleFormData((data) => void login(parseLogin(data)))}>
      <label>Email <input name="email" type="email" autocomplete="username" required /></label>
      <label>Password <input name="password" type="password" autocomplete="current-password" required /></label>
      <label><input name="remember" type="checkbox" /> Remember me</label>
      <button type="submit">Sign in</button>
      <p role="status">{message()}</p>
    </form>
  );
}
