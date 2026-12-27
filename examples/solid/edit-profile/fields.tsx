import { type CheckboxFieldView, checkboxProps, errorId, type FormError, type TextFieldView, textProps } from "@lunarhue/forms-solid";
import { createUniqueId, Show } from "solid-js";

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
  const id = createUniqueId();
  return (
    <div>
      <label for={id}>{props.label}</label>
      <Show
        when={props.multiline}
        fallback={<input {...textProps(props.field, { id })} autocomplete={props.autocomplete} required={props.required} />}
      >
        <textarea {...textProps(props.field, { id })} rows={4} required={props.required} />
      </Show>
      <Show when={props.field.dirty}>
        <small>Edited</small>
      </Show>
      <Show when={props.field.errors.length > 0}>
        <p id={errorId(id)}>{props.field.errors.map(({ message }) => message).join(" ")}</p>
      </Show>
    </div>
  );
}

export function Checkbox(props: { readonly field: CheckboxView; readonly label: string }) {
  const id = createUniqueId();
  return (
    <div>
      <input {...checkboxProps(props.field, { id })} />
      <label for={id}>{props.label}</label>
      <Show when={props.field.dirty}>
        <small>Edited</small>
      </Show>
    </div>
  );
}
