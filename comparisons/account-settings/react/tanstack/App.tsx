import { createFormHook, createFormHookContexts, revalidateLogic } from "@tanstack/react-form";
import { useState } from "react";
import { account, saveAccount } from "../../shared/server";

const { fieldContext, formContext, useFieldContext } = createFormHookContexts();

interface TextFieldProps {
  readonly label: string;
  readonly type?: "text" | "email";
  readonly autoComplete: string;
}

function TextField({ label, type = "text", autoComplete }: TextFieldProps) {
  const field = useFieldContext<string>();
  const error: string | undefined = field.state.meta.errors[0];
  const errorId = field.name + "-error";
  return (
    <div>
      <label htmlFor={field.name}>{label}</label>
      <input
        id={field.name}
        name={field.name}
        type={type}
        autoComplete={autoComplete}
        required
        value={field.state.value}
        onChange={(event) => field.handleChange(event.target.value)}
        onBlur={field.handleBlur}
        aria-invalid={!!error}
        aria-describedby={error && errorId}
      />
      {error && <p id={errorId} role="alert">{error}</p>}
    </div>
  );
}

const { useAppForm } = createFormHook({
  fieldContext,
  formContext,
  fieldComponents: { TextField },
  formComponents: {},
});

const required = (message: string) => ({
  onDynamic: ({ value }: { value: string }) => (value ? undefined : message),
});

export default function App() {
  // useForm reads its options again on every render, so the baseline has to be state.
  const [baseline, setBaseline] = useState(account);
  const form = useAppForm({
    defaultValues: baseline,
    // Runs onDynamic on the first submit, then on every change.
    validationLogic: revalidateLogic(),
    onSubmit: async ({ value, formApi }) => {
      await saveAccount(value);
      const latest = formApi.state.values;
      setBaseline(value);
      formApi.reset(value);
      // Edits made during the save stay, and are dirty against what was sent.
      formApi.reset(latest, { keepDefaultValues: true });
    },
  });

  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        event.stopPropagation();
        void form.handleSubmit();
      }}
    >
      <fieldset>
        <legend>Profile</legend>
        <form.AppField name="profile.name" validators={required("Enter your name")}>
          {(field) => <field.TextField label="Name" autoComplete="name" />}
        </form.AppField>
        <form.AppField
          name="profile.email"
          validators={{
            onDynamic: ({ value }) => {
              if (!value) return "Enter your email";
              return /^\S+@\S+\.\S+$/.test(value) ? undefined : "Enter a valid email";
            },
          }}
        >
          {(field) => <field.TextField label="Email" type="email" autoComplete="email" />}
        </form.AppField>
      </fieldset>
      <fieldset>
        <legend>Address</legend>
        <form.AppField name="address.street" validators={required("Enter your street")}>
          {(field) => <field.TextField label="Street" autoComplete="address-line1" />}
        </form.AppField>
        <form.AppField name="address.city" validators={required("Enter your city")}>
          {(field) => <field.TextField label="City" autoComplete="address-level2" />}
        </form.AppField>
        <form.AppField name="address.postcode" validators={required("Enter your postcode")}>
          {(field) => <field.TextField label="Postcode" autoComplete="postal-code" />}
        </form.AppField>
      </fieldset>
      {/* isDirty stays true after an edit is undone. isDefaultValue compares the values. */}
      <form.Subscribe selector={(state) => [!state.isDefaultValue, state.isSubmitting, state.isSubmitSuccessful]}>
        {([dirty, isSubmitting, isSubmitSuccessful]) => (
          <>
            <div className="actions">
              <button type="submit" disabled={!dirty || isSubmitting}>Save changes</button>
              <button type="button" disabled={!dirty || isSubmitting} onClick={() => form.reset()}>Reset</button>
            </div>
            <p role="status">{dirty ? "Unsaved changes" : isSubmitSuccessful && "Saved"}</p>
          </>
        )}
      </form.Subscribe>
    </form>
  );
}
