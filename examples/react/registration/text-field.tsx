import { errorId, type FormError, type TextFieldView, textProps } from "@lunarhue/forms-react";
import { useId } from "react";

interface TextView extends TextFieldView {
  readonly errors: readonly FormError[];
}

interface Props {
  readonly field: TextView;
  readonly label: string;
  readonly type?: "text" | "email" | "password";
  readonly autoComplete: string;
}

export function TextField({ field, label, type = "text", autoComplete }: Props) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id}>{label}</label>
      <input {...textProps(field, { id })} type={type} autoComplete={autoComplete} required />
      {field.errors.length > 0 && <p id={errorId(id)}>{field.errors.map(({ message }) => message).join(" ")}</p>}
    </div>
  );
}
