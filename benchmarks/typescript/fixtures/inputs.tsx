// Field components the way an app writes them once and registers them.
import {
  checkboxProps,
  type Choice,
  type FieldApi,
  inputProps,
  numberProps,
  selectProps,
} from "@lunarhue/forms-react";

interface TextFieldProps {
  readonly field: FieldApi<string>;
  readonly label: string;
}

export function TextField({ field, label }: TextFieldProps) {
  return (
    <div>
      <label htmlFor={field.id}>{label}</label>
      <input {...inputProps(field)} />
      <p id={field.errorId}>{field.shownErrors[0]?.message}</p>
    </div>
  );
}

interface NumberFieldProps {
  readonly field: FieldApi<number>;
  readonly label: string;
}

export function NumberField({ field, label }: NumberFieldProps) {
  return (
    <div>
      <label htmlFor={field.id}>{label}</label>
      <input {...numberProps(field)} />
      <p id={field.errorId}>{field.shownErrors[0]?.message}</p>
    </div>
  );
}

interface CheckboxFieldProps {
  readonly field: FieldApi<boolean>;
  readonly label: string;
}

export function CheckboxField({ field, label }: CheckboxFieldProps) {
  return (
    <label>
      <input {...checkboxProps(field)} />
      {label}
    </label>
  );
}

interface SelectFieldProps {
  readonly field: FieldApi<Choice>;
  readonly label: string;
  readonly options: readonly Choice[];
}

export function SelectField({ field, label, options }: SelectFieldProps) {
  return (
    <div>
      <label htmlFor={field.id}>{label}</label>
      <select {...selectProps(field)}>
        {options.map((option) => (
          <option key={option}>{option}</option>
        ))}
      </select>
    </div>
  );
}
