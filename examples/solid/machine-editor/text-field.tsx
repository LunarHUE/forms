import { errorId, type FormError, textProps, type TextFieldView } from "@lunarhue/forms-solid";
import { createUniqueId, Show } from "solid-js";

interface Props {
  readonly field: TextFieldView & { readonly errors: readonly FormError[] };
  readonly label: string;
}

export function TextField(props: Props) {
  const id = createUniqueId();
  const control = textProps(props.field, { id });
  return (
    <div>
      <label for={id}>{props.label}</label>
      <input {...control} />
      <Show when={props.field.errors.length > 0}>
        <p id={errorId(id)}>{props.field.errors.map(({ message }) => message).join(" ")}</p>
      </Show>
    </div>
  );
}
