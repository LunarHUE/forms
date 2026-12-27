import { type FormError, textProps, type TextFieldView } from "@lunarhue/forms-react";

interface Props {
  readonly field: TextFieldView & { readonly errors: readonly FormError[] };
  readonly label: string;
}

export function TextField({ field, label }: Props) {
  const control = textProps(field);
  return (
    <div>
      <label htmlFor={field.id}>{label}</label>
      <input {...control} />
      {field.errors.length > 0 && <p id={field.errorId}>{field.errors.map(({ message }) => message).join(" ")}</p>}
    </div>
  );
}
