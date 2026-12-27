// Bind native inputs with textProps and checkboxProps, and show a field's errors.
import {
  checkboxProps,
  createForm,
  define,
  errorId,
  field,
  handleSubmit,
  pipe,
  textProps,
  validate,
  withFields,
  withValidation,
} from "@lunarhue/forms-solid";
import { Show } from "solid-js";

const isEmail = validate((value: string) => (value.includes("@") ? undefined : { message: "Enter an email address." }));

const defineForm = pipe(define, withFields, withValidation);

const newsletter = defineForm({
  fields: { email: field("", isEmail), weekly: field(true) },
  onSubmit: (values) => console.log(values),
});

export default function Newsletter() {
  const form = createForm(newsletter);
  return (
    <form onSubmit={handleSubmit(form)} novalidate>
      <label for="email">Email</label>
      <form.Field name="email">
        {/* The field's value and errors are getters, so don't destructure them. */}
        {(email) => (
          <>
            <input type="email" {...textProps(email, { id: "email" })} />
            {/* textProps points aria-describedby at errorId(id) while there are errors. */}
            <Show when={email.errors.length > 0}>
              <p id={errorId("email")}>{email.errors[0]?.message}</p>
            </Show>
          </>
        )}
      </form.Field>

      <form.Field name="weekly">
        {(weekly) => <label><input {...checkboxProps(weekly)} /> Send it weekly</label>}
      </form.Field>

      <button type="submit">Subscribe</button>
    </form>
  );
}
