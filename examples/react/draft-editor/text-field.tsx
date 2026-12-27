import { type FormError, textProps, type TextFieldView } from "@lunarhue/forms-react";

interface Props {
  readonly field: TextFieldView & { readonly errors: readonly FormError[] };
  readonly label: string;
  readonly multiline?: boolean;
}

export function TextField({ field, label, multiline = false }: Props) {
  const control = textProps(field);
  return (
    <div>
      <label htmlFor={field.id}>{label}</label>
      {multiline ? <textarea {...control} rows={8} /> : <input {...control} />}
      {field.errors.length > 0 && <p id={field.errorId}>{field.errors.map(({ message }) => message).join(" ")}</p>}
    </div>
  );
}
