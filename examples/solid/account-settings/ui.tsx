import {
  type AnyMountedForm,
  checkboxProps,
  type CheckboxFieldView,
  createSelection,
  textProps,
  type TextFieldView,
} from "@lunarhue/forms-solid";
import { Show } from "solid-js";

interface TextFieldProps {
  readonly field: TextFieldView;
  readonly label: string;
  readonly type?: "text" | "email";
  readonly autocomplete?: string;
}

export function TextField(props: TextFieldProps) {
  return (
    <div>
      <label for={props.field.id}>{props.label}</label>
      <input {...textProps(props.field)} type={props.type ?? "text"} autocomplete={props.autocomplete} />
      <Show when={props.field.errors.length > 0}>
        <p id={props.field.errorId} role="alert">{props.field.errors[0]?.message}</p>
      </Show>
    </div>
  );
}

interface CheckboxFieldProps {
  readonly field: CheckboxFieldView;
  readonly label: string;
}

export function CheckboxField(props: CheckboxFieldProps) {
  return <label><input {...checkboxProps(props.field)} /> {props.label}</label>;
}

interface SaveBarProps {
  readonly form: Pick<AnyMountedForm, "get" | "subscribe" | "status" | "reset">;
}

/** Subscribe to whether edits or errors exist, so typing needn't update the bar on every keystroke. */
export function SaveBar(props: SaveBarProps) {
  // The form stays the same for the life of this component.
  const { form } = props;
  const dirty = createSelection(form, (state) => Object.keys(state.dirty).length > 0);
  const hasErrors = createSelection(form, (state) => Object.keys(state.errors).length > 0);
  const saving = () => form.status().status === "submitting";
  const message = () => {
    const { status } = form.status();
    if (status === "submitting") return "Saving…";
    if (status === "failed") return "Couldn't save your settings. Try again.";
    if (status === "invalid" && hasErrors()) return "Fix the highlighted fields before saving.";
    if (dirty()) return "You have unsaved changes.";
    return status === "succeeded" ? "Settings saved." : "";
  };

  return (
    <div>
      <button type="submit">Save changes</button>
      <button type="button" disabled={saving()} onClick={() => form.reset()}>Discard changes</button>
      <p role="status">{message()}</p>
    </div>
  );
}
