import { type FormError, type TextFieldView, textProps } from "@lunarhue/forms-solid";
import { Show } from "solid-js";

interface TextView extends TextFieldView {
  readonly errors: readonly FormError[];
}

interface Props {
  readonly field: TextView;
  readonly label: string;
  readonly type?: "text" | "email" | "password";
  readonly autocomplete: string;
}

export function TextField(props: Props) {
  return (
    <div>
      <label for={props.field.id}>{props.label}</label>
      <input {...textProps(props.field)} type={props.type ?? "text"} autocomplete={props.autocomplete} required />
      <Show when={props.field.errors.length > 0}>
        <p id={props.field.errorId}>{props.field.errors.map(({ message }) => message).join(" ")}</p>
      </Show>
    </div>
  );
}
