import { type CheckboxFieldView, checkboxProps, errorId, type FormError, type TextFieldView, textProps } from "@lunarhue/forms-react";
import { useId } from "react";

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
  const id = useId();
  const props = { ...textProps(field, { id }), autoComplete, required };
  return (
    <div>
      <label htmlFor={id}>{label}</label>
      {multiline ? <textarea {...props} rows={4} /> : <input {...props} />}
      {field.dirty && <small>Edited</small>}
      {field.errors.length > 0 && <p id={errorId(id)}>{field.errors.map(({ message }) => message).join(" ")}</p>}
    </div>
  );
}

export function Checkbox({ field, label }: { readonly field: CheckboxView; readonly label: string }) {
  const id = useId();
  return (
    <div>
      <input {...checkboxProps(field, { id })} />
      <label htmlFor={id}>{label}</label>
      {field.dirty && <small>Edited</small>}
    </div>
  );
}
