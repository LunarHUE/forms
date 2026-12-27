import { errorId, fieldId, type FormError, textProps, type TextFieldView } from "@lunarhue/forms-react";
import type { Usage } from "./form.js";

interface TextFieldProps {
  readonly field: TextFieldView & { readonly errors: readonly FormError[] };
  readonly label: string;
  readonly type?: "text" | "email";
  readonly inputMode?: "numeric";
  readonly autoComplete?: string;
}

export function TextField({ field, label, type = "text", inputMode, autoComplete }: TextFieldProps) {
  const id = fieldId("onboarding", [field.handle.key]);
  const error = field.errors[0];
  return (
    <div>
      <label htmlFor={id}>{label}</label>
      <input {...textProps(field, { id })} type={type} inputMode={inputMode} autoComplete={autoComplete} />
      {error && <p id={errorId(id)} role="alert">{error.message}</p>}
    </div>
  );
}

const options: readonly { readonly value: Usage; readonly label: string }[] = [
  { value: "personal", label: "Just me" },
  { value: "team", label: "My team" },
];

interface UsageFieldProps {
  readonly value: Usage;
  readonly onChange: (value: Usage) => void;
}

export function UsageField({ value, onChange }: UsageFieldProps) {
  return (
    <fieldset>
      <legend>Who will use it?</legend>
      {options.map((option) => (
        <label key={option.value}>
          <input type="radio" name="usage" value={option.value} checked={option.value === value} onChange={() => onChange(option.value)} />
          {" "}{option.label}
        </label>
      ))}
    </fieldset>
  );
}
