import { type CheckboxFieldView, checkboxProps, errorId, type FormError, type TextFieldView, textProps } from "@lunarhue/forms-react";
import { useId } from "react";

interface TextView extends TextFieldView {
  readonly errors: readonly FormError[];
}

interface TextFieldProps {
  readonly field: TextView;
  readonly label: string;
  readonly autoComplete: string;
}

export function TextField({ field, label, autoComplete }: TextFieldProps) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id}>{label}</label>
      <input {...textProps(field, { id })} autoComplete={autoComplete} required />
      {field.errors.length > 0 && <p id={errorId(id)}>{field.errors.map(({ message }) => message).join(" ")}</p>}
    </div>
  );
}

export function Checkbox({ field, label }: { readonly field: CheckboxFieldView; readonly label: string }) {
  const id = useId();
  return (
    <div>
      <input {...checkboxProps(field, { id })} />
      <label htmlFor={id}>{label}</label>
    </div>
  );
}
