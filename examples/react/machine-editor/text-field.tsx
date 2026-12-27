import { errorId, type FormError, textProps, type TextFieldView } from "@lunarhue/forms-react";
import { useId } from "react";

interface Props {
  readonly field: TextFieldView & { readonly errors: readonly FormError[] };
  readonly label: string;
}

export function TextField({ field, label }: Props) {
  const id = useId();
  const control = textProps(field, { id });
  return (
    <div>
      <label htmlFor={id}>{label}</label>
      <input {...control} />
      {field.errors.length > 0 && <p id={errorId(id)}>{field.errors.map(({ message }) => message).join(" ")}</p>}
    </div>
  );
}
