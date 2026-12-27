import { errorId, type FormError, type TextFieldView, textProps } from "@lunarhue/forms-solid";
import { createUniqueId, Show } from "solid-js";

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
  const id = createUniqueId();
  return (
    <div>
      <label for={id}>{props.label}</label>
      <input {...textProps(props.field, { id })} type={props.type ?? "text"} autocomplete={props.autocomplete} required />
      <Show when={props.field.errors.length > 0}>
        <p id={errorId(id)}>{props.field.errors.map(({ message }) => message).join(" ")}</p>
      </Show>
    </div>
  );
}
