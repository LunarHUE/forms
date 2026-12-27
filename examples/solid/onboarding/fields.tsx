import { type FormError, textProps, type TextFieldView } from "@lunarhue/forms-solid";
import { For, Show } from "solid-js";
import type { Usage } from "./form.js";

interface TextFieldProps {
  readonly field: TextFieldView & { readonly errors: readonly FormError[] };
  readonly label: string;
  readonly type?: "text" | "email";
  readonly inputmode?: "numeric";
  readonly autocomplete?: string;
}

export function TextField(props: TextFieldProps) {
  return (
    <div>
      <label for={props.field.id}>{props.label}</label>
      <input
        {...textProps(props.field)}
        type={props.type ?? "text"}
        inputmode={props.inputmode}
        autocomplete={props.autocomplete}
      />
      <Show when={props.field.errors.length > 0}>
        <p id={props.field.errorId} role="alert">{props.field.errors[0]?.message}</p>
      </Show>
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

export function UsageField(props: UsageFieldProps) {
  return (
    <fieldset>
      <legend>Who will use it?</legend>
      <For each={options}>
        {(option) => (
          <label>
            <input type="radio" name="usage" value={option.value} checked={option.value === props.value} onChange={() => props.onChange(option.value)} />
            {" "}{option.label}
          </label>
        )}
      </For>
    </fieldset>
  );
}
