import { errorId, type FormError, textProps, type TextFieldView } from "@lunarhue/forms-react";
import { useId } from "react";

interface Props {
  readonly field: TextFieldView & { readonly errors: readonly FormError[] };
  readonly label: string;
  readonly multiline?: boolean;
}

export function TextField({ field, label, multiline = false }: Props) {
  const id = useId();
  const control = textProps(field, { id });
  return (
    <div>
      <label htmlFor={id}>{label}</label>
      {multiline ? <textarea {...control} rows={8} /> : <input {...control} />}
      {field.errors.length > 0 && <p id={errorId(id)}>{field.errors.map(({ message }) => message).join(" ")}</p>}
    </div>
  );
}
