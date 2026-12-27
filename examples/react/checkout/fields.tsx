import { type CheckboxFieldView, checkboxProps, type FormError, type TextFieldView, textProps } from "@lunarhue/forms-react";

interface TextView extends TextFieldView {
  readonly errors: readonly FormError[];
}

interface TextFieldProps {
  readonly field: TextView;
  readonly label: string;
  readonly autoComplete: string;
}

export function TextField({ field, label, autoComplete }: TextFieldProps) {
  return (
    <div>
      <label htmlFor={field.id}>{label}</label>
      <input {...textProps(field)} autoComplete={autoComplete} required />
      {field.errors.length > 0 && <p id={field.errorId}>{field.errors.map(({ message }) => message).join(" ")}</p>}
    </div>
  );
}

export function Checkbox({ field, label }: { readonly field: CheckboxFieldView; readonly label: string }) {
  return (
    <div>
      <input {...checkboxProps(field)} />
      <label htmlFor={field.id}>{label}</label>
    </div>
  );
}
