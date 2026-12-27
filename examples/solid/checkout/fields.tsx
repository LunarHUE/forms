import { type CheckboxFieldView, checkboxProps, type FormError, type TextFieldView, textProps } from "@lunarhue/forms-solid";
import { Show } from "solid-js";

interface TextView extends TextFieldView {
  readonly errors: readonly FormError[];
}

interface TextFieldProps {
  readonly field: TextView;
  readonly label: string;
  readonly autocomplete: string;
}

export function TextField(props: TextFieldProps) {
  return (
    <div>
      <label for={props.field.id}>{props.label}</label>
      <input {...textProps(props.field)} autocomplete={props.autocomplete} required />
      <Show when={props.field.errors.length > 0}>
        <p id={props.field.errorId}>{props.field.errors.map(({ message }) => message).join(" ")}</p>
      </Show>
    </div>
  );
}

export function Checkbox(props: { readonly field: CheckboxFieldView; readonly label: string }) {
  return (
    <div>
      <input {...checkboxProps(props.field)} />
      <label for={props.field.id}>{props.label}</label>
    </div>
  );
}
