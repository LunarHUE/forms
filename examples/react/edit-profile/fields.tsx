import { type CheckboxFieldView, checkboxProps, type FormError, type TextFieldView, textProps } from "@lunarhue/forms-react";

interface TextView extends TextFieldView {
  readonly errors: readonly FormError[];
  readonly dirty: boolean;
}

interface CheckboxView extends CheckboxFieldView {
  readonly dirty: boolean;
}

interface TextFieldProps {
  readonly field: TextView;
  readonly label: string;
  readonly multiline?: boolean;
  readonly autoComplete?: string;
  readonly required?: boolean;
}

export function TextField({ field, label, multiline = false, autoComplete, required = false }: TextFieldProps) {
  const props = { ...textProps(field), autoComplete, required };
  return (
    <div>
      <label htmlFor={field.id}>{label}</label>
      {multiline ? <textarea {...props} rows={4} /> : <input {...props} />}
      {field.dirty && <small>Edited</small>}
      {field.errors.length > 0 && <p id={field.errorId}>{field.errors.map(({ message }) => message).join(" ")}</p>}
    </div>
  );
}

export function Checkbox({ field, label }: { readonly field: CheckboxView; readonly label: string }) {
  return (
    <div>
      <input {...checkboxProps(field)} />
      <label htmlFor={field.id}>{label}</label>
      {field.dirty && <small>Edited</small>}
    </div>
  );
}
