// Ask the server about a value once typing pauses for 300 ms. The length check
// runs at once, and the request only starts for values that pass it. Its answer
// is a hint, since somebody can take the name before the submit arrives.
import {
  debounce,
  define,
  field,
  fieldTiming,
  pipe,
  validate,
  validateAsync,
  withFields,
  withReject,
  withTimedValidation,
  type AsyncCheckContext,
} from "@lunarhue/forms-core";

const longEnough = validate((name: string) => (name.length < 3 ? { message: "Use at least 3 characters" } : undefined));

// An edit aborts `signal`, so an outdated request stops.
const available = async (name: string, { signal }: AsyncCheckContext) => {
  const response = await fetch(`/api/usernames/${encodeURIComponent(name)}`, { signal: signal ?? null });
  // This API answers 404 for a name that nobody has.
  if (response.status === 404) return undefined;
  if (!response.ok) throw new Error("Could not check the username");
  return { message: "Already taken" };
};

// Every form made with one timing shares its `onFailure`. Make one definition
// per mounted form, so that `showCheckFailure` can write to that form's page.
export const createSignup = (showCheckFailure: (message: string) => void) => {
  const defineForm = pipe(
    define,
    withFields,
    withTimedValidation(
      fieldTiming({
        on: "input",
        // Gets what a check threw after an edit or blur, but never an aborted check.
        // The field keeps the errors it had.
        onFailure: () => { showCheckFailure("Could not check the username"); },
      }),
    ),
    withReject,
  );

  return defineForm({
    fields: {
      username: field("", longEnough, debounce(300, validateAsync(available))),
    },
    // A submit runs `available` again without the delay. If that throws, the
    // submission settles as `failed` and this doesn't run.
    onSubmit: async (values, { reject, signal }) => {
      const response = await fetch("/api/signup", { method: "POST", body: JSON.stringify(values), signal });
      // The server decides, whatever `available` said.
      if (response.status === 409) {
        reject({ username: { message: "Already taken" } });
        return;
      }
      if (!response.ok) throw new Error("Could not sign up");
    },
  });
};
