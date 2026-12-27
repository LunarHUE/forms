import { type CheckboxFieldView, checkboxProps, type FormError, type TextFieldView, textProps } from "@lunarhue/forms-solid";
import { Show } from "solid-js";

interface TextView extends TextFieldView {
  readonly errors: readonly FormError[];
  readonly dirty: boolean;
}

interface CheckboxView extends CheckboxFieldView {
  readonly dirty: boolean;
}

interface TextFieldProps {
  readonly field: TextView;
  readonly label: string;
  readonly multiline?: boolean;
  readonly autocomplete?: string;
  readonly required?: boolean;
}

export function TextField(props: TextFieldProps) {
  return (
    <div>
      <label for={props.field.id}>{props.label}</label>
      <Show
        when={props.multiline}
        fallback={<input {...textProps(props.field)} autocomplete={props.autocomplete} required={props.required} />}
      >
        <textarea {...textProps(props.field)} rows={4} required={props.required} />
      </Show>
      <Show when={props.field.dirty}>
        <small>Edited</small>
      </Show>
      <Show when={props.field.errors.length > 0}>
        <p id={props.field.errorId}>{props.field.errors.map(({ message }) => message).join(" ")}</p>
      </Show>
    </div>
  );
}

export function Checkbox(props: { readonly field: CheckboxView; readonly label: string }) {
  return (
    <div>
      <input {...checkboxProps(props.field)} />
      <label for={props.field.id}>{props.label}</label>
      <Show when={props.field.dirty}>
        <small>Edited</small>
      </Show>
    </div>
  );
}
