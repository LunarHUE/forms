import { type CheckboxFieldView, checkboxProps, errorId, type FormError, type TextFieldView, textProps } from "@lunarhue/forms-solid";
import { createUniqueId, Show } from "solid-js";

interface TextView extends TextFieldView {
  readonly errors: readonly FormError[];
}

interface TextFieldProps {
  readonly field: TextView;
  readonly label: string;
  readonly autocomplete: string;
}

export function TextField(props: TextFieldProps) {
  const id = createUniqueId();
  return (
    <div>
      <label for={id}>{props.label}</label>
      <input {...textProps(props.field, { id })} autocomplete={props.autocomplete} required />
      <Show when={props.field.errors.length > 0}>
        <p id={errorId(id)}>{props.field.errors.map(({ message }) => message).join(" ")}</p>
      </Show>
    </div>
  );
}

export function Checkbox(props: { readonly field: CheckboxFieldView; readonly label: string }) {
  const id = createUniqueId();
  return (
    <div>
      <input {...checkboxProps(props.field, { id })} />
      <label for={id}>{props.label}</label>
    </div>
  );
}
