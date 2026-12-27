import { type FormError, textProps, type TextFieldView } from "@lunarhue/forms-solid";
import { Show } from "solid-js";

interface Props {
  readonly field: TextFieldView & { readonly errors: readonly FormError[] };
  readonly label: string;
}

export function TextField(props: Props) {
  const control = textProps(props.field);
  return (
    <div>
      <label for={props.field.id}>{props.label}</label>
      <input {...control} />
      <Show when={props.field.errors.length > 0}>
        <p id={props.field.errorId}>{props.field.errors.map(({ message }) => message).join(" ")}</p>
      </Show>
    </div>
  );
}
