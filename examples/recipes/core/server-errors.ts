// Put an error from the server on its field. `reject` settles the submission as
// `rejected` and skips fields that were edited while the request ran.
import { define, field, pipe, withFields, withReject } from "@lunarhue/forms-core";

const defineForm = pipe(define, withFields, withReject);

export const signup = defineForm({
  fields: { email: field(""), password: field("") },
  onSubmit: async (values, { reject, signal }) => {
    const response = await fetch("/api/signup", { method: "POST", body: JSON.stringify(values), signal });
    if (response.status === 409) {
      reject({ email: { message: "This email already has an account" } });
      return;
    }
    // A throw settles the submission as `failed`.
    if (!response.ok) throw new Error("Could not sign up");
  },
});
