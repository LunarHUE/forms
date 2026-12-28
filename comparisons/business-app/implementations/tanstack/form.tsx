import {
  type AnyFieldApi,
  type AnyFormApi,
  createFormHook,
  createFormHookContexts,
  getBy,
  revalidateLogic,
  useSelector,
} from "@tanstack/react-form";
import type { ComponentProps, FormEvent, ReactNode } from "react";
import * as fields from "../../app/components/fields";
import { FormActions, FormError } from "../../app/components/form";

const { fieldContext, formContext, useFieldContext, useFormContext } = createFormHookContexts();

/** Validates on the first submit, then on every change. */
export const validationLogic = revalidateLogic();

/** Listeners for a field that a choice shows. After a failed submit, its error shows as soon as it does. */
export const revalidateOnMount = {
  onMount: ({ fieldApi: { form, name } }: { readonly fieldApi: AnyFieldApi }) => {
    if (form.state.submissionAttempts > 0) void form.validateField(name, "change");
  },
};

/** Resets to what the server saved, but keeps what was typed since `submitted` was sent. */
export function rebase<T>(form: AnyFormApi, submitted: T, saved: T) {
  const edits = Object.keys(form.fieldInfo)
    .map((name) => ({ name, value: form.getFieldValue(name) as unknown }))
    .filter(({ name, value }) => value !== getBy(submitted, name));
  form.reset(saved);
  for (const { name, value } of edits) form.setFieldValue(name, value);
}

/** The props that connect a shared control to its field. */
type Connected = "name" | "value" | "checked" | "onChange" | "error";

interface FieldErrors {
  readonly isTouched: boolean;
  // Inside a field group, TanStack types each error as undefined.
  readonly errors: readonly ({ readonly message: string } | undefined)[];
}

/** The first message, once the field is touched. A line added after a failed submit has errors before that. */
export const firstError = ({ isTouched, errors }: FieldErrors) => (isTouched ? errors[0]?.message : undefined);

// Nothing here passes `field.handleBlur`. No form validates on blur, and TanStack clears a server's error on it.
function useText() {
  const { name, state, handleChange } = useFieldContext<string>();
  return {
    name,
    value: state.value,
    error: firstError(state.meta),
    onChange: ({ target }: { readonly target: { readonly value: string } }) => handleChange(target.value),
  };
}

const TextField = (props: Omit<ComponentProps<typeof fields.TextField>, Connected>) => (
  <fields.TextField {...props} {...useText()} />
);

const MoneyField = (props: Omit<ComponentProps<typeof fields.MoneyField>, Connected>) => (
  <fields.MoneyField {...props} {...useText()} />
);

const TextAreaField = (props: Omit<ComponentProps<typeof fields.TextAreaField>, Connected>) => (
  <fields.TextAreaField {...props} {...useText()} />
);

const SelectField = (props: Omit<ComponentProps<typeof fields.SelectField>, Connected>) => (
  <fields.SelectField {...props} {...useText()} />
);

function CheckboxField(props: Omit<ComponentProps<typeof fields.CheckboxField>, Connected>) {
  const { name, state, handleChange } = useFieldContext<boolean>();
  return (
    <fields.CheckboxField
      {...props}
      name={name}
      checked={state.value}
      error={firstError(state.meta)}
      onChange={({ target }) => handleChange(target.checked)}
    />
  );
}

function Form({ children }: { readonly children: ReactNode }) {
  const form = useFormContext();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const element = event.currentTarget;
    // The last attempt's server errors would count as invalid and block this one.
    form.setErrorMap({ onSubmit: { fields: {} } });
    try {
      await form.handleSubmit();
    } catch {
      form.setErrorMap({ onSubmit: { form: "Something went wrong. Try again.", fields: {} } });
    }
    element.querySelector<HTMLElement>("[aria-invalid=true]")?.focus();
  }

  return (
    <form className="form" noValidate onSubmit={submit}>
      {children}
    </form>
  );
}

/** Why the last request failed, unless a field shows it. */
function ServerError() {
  const { store } = useFormContext();
  return <FormError message={useSelector(store, (state) => state.errorMap.onSubmit)} />;
}

function CreateActions({ submitLabel }: { readonly submitLabel: string }) {
  const { store } = useFormContext();
  const submitting = useSelector(store, (state) => state.isSubmitting);
  return (
    <>
      <ServerError />
      <FormActions submitLabel={submitLabel} submitting={submitting} />
    </>
  );
}

function EditActions({ submitLabel }: { readonly submitLabel: string }) {
  const { store, reset } = useFormContext();
  const submitting = useSelector(store, (state) => state.isSubmitting);
  const dirty = useSelector(store, (state) => !state.isDefaultValue);
  return (
    <>
      <ServerError />
      <FormActions submitLabel={submitLabel} submitting={submitting} dirty={dirty} onReset={() => reset()} />
    </>
  );
}

export const { useAppForm, withForm, withFieldGroup } = createFormHook({
  fieldContext,
  formContext,
  fieldComponents: { TextField, MoneyField, TextAreaField, SelectField, CheckboxField },
  formComponents: { Form, CreateActions, EditActions },
});
