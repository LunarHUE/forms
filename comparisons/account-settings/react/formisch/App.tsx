import { Field, type FieldElementProps, Form, reset, useForm } from "@formisch/react";
import { useState } from "react";
import * as v from "valibot";
import { account, saveAccount } from "../../shared/server";

const required = (message: string) => v.pipe(v.string(), v.nonEmpty(message));

const schema = v.object({
  profile: v.object({
    name: required("Enter your name"),
    email: v.pipe(required("Enter your email"), v.regex(/^\S+@\S+\.\S+$/, "Enter a valid email")),
  }),
  address: v.object({
    street: required("Enter your street"),
    city: required("Enter your city"),
    postcode: required("Enter your postcode"),
  }),
});

interface TextFieldProps extends FieldElementProps {
  readonly label: string;
  readonly type?: "text" | "email";
  readonly autoComplete: string;
  readonly input: string | undefined;
  readonly errors: readonly string[] | null;
}

function TextField({ label, type = "text", input, errors, ...props }: TextFieldProps) {
  const errorId = props.name + "-error";
  return (
    <div>
      <label htmlFor={props.name}>{label}</label>
      <input
        {...props}
        id={props.name}
        type={type}
        required
        value={input}
        aria-invalid={!!errors}
        aria-describedby={errors ? errorId : undefined}
      />
      {errors && <p id={errorId} role="alert">{errors[0]}</p>}
    </div>
  );
}

export default function App() {
  const form = useForm({ schema, initialInput: account });
  const [saved, setSaved] = useState(false);
  const disabled = !form.isDirty || form.isSubmitting;

  const onSubmit = async (values: v.InferOutput<typeof schema>) => {
    await saveAccount(values);
    // Edits made during the save stay, and are dirty against what was sent.
    reset(form, { initialInput: values, keepInput: true });
    setSaved(true);
  };

  return (
    <Form of={form} onSubmit={onSubmit}>
      <fieldset>
        <legend>Profile</legend>
        <Field of={form} path={["profile", "name"]}>
          {({ props, input, errors }) => (
            <TextField {...props} input={input} errors={errors} label="Name" autoComplete="name" />
          )}
        </Field>
        <Field of={form} path={["profile", "email"]}>
          {({ props, input, errors }) => (
            <TextField {...props} input={input} errors={errors} label="Email" type="email" autoComplete="email" />
          )}
        </Field>
      </fieldset>
      <fieldset>
        <legend>Address</legend>
        <Field of={form} path={["address", "street"]}>
          {({ props, input, errors }) => (
            <TextField {...props} input={input} errors={errors} label="Street" autoComplete="address-line1" />
          )}
        </Field>
        <Field of={form} path={["address", "city"]}>
          {({ props, input, errors }) => (
            <TextField {...props} input={input} errors={errors} label="City" autoComplete="address-level2" />
          )}
        </Field>
        <Field of={form} path={["address", "postcode"]}>
          {({ props, input, errors }) => (
            <TextField {...props} input={input} errors={errors} label="Postcode" autoComplete="postal-code" />
          )}
        </Field>
      </fieldset>
      <div className="actions">
        <button type="submit" disabled={disabled}>Save changes</button>
        <button
          type="button"
          disabled={disabled}
          onClick={() => {
            reset(form);
            setSaved(false);
          }}
        >
          Reset
        </button>
      </div>
      <p role="status">{form.isDirty ? "Unsaved changes" : saved && "Saved"}</p>
    </Form>
  );
}
