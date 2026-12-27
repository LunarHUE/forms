import { type TextFieldView, textProps } from "@lunarhue/forms-react";

interface Props {
  readonly field: TextFieldView;
  readonly label: string;
  readonly type?: "text" | "email" | "password";
  readonly autoComplete: string;
}

export function TextField({ field, label, type = "text", autoComplete }: Props) {
  return (
    <div>
      <label htmlFor={field.id}>{label}</label>
      <input {...textProps(field)} type={type} autoComplete={autoComplete} required />
      {field.errors.length > 0 && <p id={field.errorId}>{field.errors.map(({ message }) => message).join(" ")}</p>}
    </div>
  );
}
