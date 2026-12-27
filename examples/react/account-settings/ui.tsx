import {
  type AnyMountedForm,
  checkboxProps,
  type CheckboxFieldView,
  errorId,
  fieldId,
  type FormError,
  textProps,
  type TextFieldView,
  useSelector,
  useSubmitStatus,
} from "@lunarhue/forms-react";

interface TextFieldProps {
  readonly field: TextFieldView & { readonly errors: readonly FormError[] };
  readonly label: string;
  readonly type?: "text" | "email";
  readonly autoComplete?: string;
}

export function TextField({ field, label, type = "text", autoComplete }: TextFieldProps) {
  const id = fieldId("account", [field.handle.key]);
  const error = field.errors[0];
  return (
    <div>
      <label htmlFor={id}>{label}</label>
      <input {...textProps(field, { id })} type={type} autoComplete={autoComplete} />
      {error && <p id={errorId(id)} role="alert">{error.message}</p>}
    </div>
  );
}

interface CheckboxFieldProps {
  readonly field: CheckboxFieldView;
  readonly label: string;
}

export function CheckboxField({ field, label }: CheckboxFieldProps) {
  return <label><input {...checkboxProps(field)} /> {label}</label>;
}

interface SaveBarProps {
  readonly form: Pick<AnyMountedForm, "get" | "subscribe" | "status" | "reset">;
}

/** Works on any form. It renders when `dirty` flips or the submission changes, not on every edit. */
export function SaveBar({ form }: SaveBarProps) {
  const dirty = useSelector(form, (state) => Object.keys(state.dirty).length > 0);
  const { status } = useSubmitStatus(form);
  const saving = status === "submitting";

  let message = "";
  if (saving) message = "Saving…";
  else if (status === "failed") message = "Couldn't save your settings. Try again.";
  else if (dirty) message = "You have unsaved changes.";
  else if (status === "succeeded") message = "Settings saved.";

  return (
    <div>
      <button type="submit">Save changes</button>
      <button type="button" disabled={saving} onClick={() => form.reset()}>Discard changes</button>
      <p role="status">{message}</p>
    </div>
  );
}
