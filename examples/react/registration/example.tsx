import {
  debounce,
  define,
  field,
  fieldTiming,
  handleSubmit,
  pipe,
  type TimedHandle,
  useFieldPending,
  useFieldState,
  useForm,
  useSubmitStatus,
  validate,
  validateAsync,
  validateWith,
  withFields,
  withReject,
  withTimedValidation,
  withUI,
} from "@lunarhue/forms-react";
import { useState } from "react";
import { TextField } from "./text-field.js";

/** Stands in for the network. Like `fetch`, it stops and rejects when `signal` aborts. */
const respond = (signal: AbortSignal | undefined) =>
  new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, 300);
    signal?.addEventListener("abort", () => {
      clearTimeout(timer);
      reject(signal.reason);
    });
  });

const listedUsernames = new Set(["ada", "grace"]);

/** Only a hint. Somebody can take the name between this answer and the submit. */
const isListed = async (username: string, signal: AbortSignal | undefined) => {
  await respond(signal);
  if (username.toLowerCase() === "offline") return "offline";
  return listedUsernames.has(username.toLowerCase());
};

/** Has the final say. It refuses `linus`, which the lookup doesn't list yet. */
const createAccount = async ({ username }: { email: string; username: string; password: string }, signal: AbortSignal) => {
  await respond(signal);
  const name = username.toLowerCase();
  return listedUsernames.has(name) || name === "linus" ? "username-taken" : "created";
};

const required = validate((value: string) => (value.trim() ? undefined : { message: "Required" }));
const emailFormat = validate((value: string) => (/^\S+@\S+\.\S+$/.test(value) ? undefined : { message: "Enter an email address" }));
const minLength = (length: number) =>
  validate((value: string) => (value.length >= length ? undefined : { message: `Use at least ${length} characters` }));
const matchesPassword = validateWith(["password"], (confirmation: string, { password }: { password: string }) =>
  confirmation === password ? undefined : { message: "The passwords don't match" },
);

/** The last lookup that could not confirm a name was taken. */
interface Lookup {
  readonly username: string;
  readonly status: "available" | "failed";
}

// Keep lookup feedback local to this instance.
const createRegistration = (report: (lookup: Lookup | undefined) => void) => {
  const defineForm = pipe(
    define,
    withFields,
    withTimedValidation(fieldTiming()),
    withReject,
    withUI({ fields: { TextField } }),
  );

  const available = validateAsync(async (username: string, { signal }) => {
    const taken = await isListed(username, signal);
    if (signal?.aborted) return undefined;
    if (taken === true) return { message: "That username is taken" };
    // A lookup outage needn't block sign-up. The server always checks again.
    report({ username, status: taken === "offline" ? "failed" : "available" });
    return undefined;
  });

  return defineForm({
    fields: {
      email: field("", required, emailFormat),
      username: field("", minLength(3), debounce(400, available)),
      password: field("", minLength(12)),
      confirmation: field("", required, matchesPassword),
    },
    onSubmit: async ({ email, username, password }, { reject, signal }) => {
      report(undefined);
      const outcome = await createAccount({ email, username, password }, signal);
      if (outcome === "username-taken") return reject({ username: { message: "Someone just took that username" } });
      return username;
    },
  });
};

const messages = {
  idle: "",
  submitting: "Creating your account...",
  invalid: "Fix the errors above, then submit again.",
  rejected: "Your account wasn't created. Fix the errors above, then submit again.",
  cancelled: "",
  failed: "Couldn't create your account. Try again.",
};

function UsernameStatus({ username, lookup }: { readonly username: TimedHandle<string>; readonly lookup: Lookup | undefined }) {
  const { value, errors } = useFieldState(username);
  const checking = useFieldPending(username);
  let message = "";
  if (checking) message = "Checking availability...";
  // The lookup may be about an older value.
  else if (lookup?.username !== value) message = "";
  else if (lookup.status === "failed") message = "Couldn't check that username. The server will check on submit.";
  else if (errors.length === 0) message = `${value} looks available.`;
  return <p role="status">{message}</p>;
}

export function Example() {
  const [lookup, setLookup] = useState<Lookup>();
  const [registration] = useState(() => createRegistration(setLookup));
  const form = useForm(registration);
  const submission = useSubmitStatus(form);

  return (
    <form method="post" noValidate onSubmit={handleSubmit(form)}>
      <h2>Create an account</h2>
      <form.TextField name="email" label="Email" type="email" autoComplete="email" />
      <form.TextField name="username" label="Username" autoComplete="username" />
      <UsernameStatus username={form.field("username")} lookup={lookup} />
      <form.TextField name="password" label="Password" type="password" autoComplete="new-password" />
      <form.TextField name="confirmation" label="Confirm password" type="password" autoComplete="new-password" />
      <button type="submit" disabled={submission.status === "submitting"}>
        Create account
      </button>
      <p role="status">
        {submission.status === "succeeded" ? `Welcome, ${submission.result}.` : messages[submission.status]}
      </p>
    </form>
  );
}
