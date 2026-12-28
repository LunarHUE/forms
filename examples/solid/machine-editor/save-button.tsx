import type { FormOf, RowErrorPath, SubmitStatus, UnappliedRowErrors } from "@lunarhue/forms-solid";
import { For, Show } from "solid-js";
import type { machineEditor } from "./editor.js";

const saveText: Record<SubmitStatus<unknown>["status"], string> = {
  idle: "",
  submitting: "Saving…",
  succeeded: "Machine saved",
  invalid: "Fix the marked fields and save again",
  rejected: "The server refused this machine. Nothing was saved.",
  cancelled: "",
  failed: "Could not reach the server. Try again.",
};

/** `["disks", 0, "label"]` as `disks 1 label`. */
const nameOf = (path: RowErrorPath) => path.map((part) => (typeof part === "number" ? part + 1 : part)).join(" ");

/** Says why an error is on no field. */
function explain(entry: UnappliedRowErrors): string {
  const text = entry.errors.map(({ message }) => message).join(" ");
  if (entry.reason === "removed") return `You removed the row this was about: ${text}`;
  if (entry.reason === "changed") return `You edited this field during the save, so save again to check it (${nameOf(entry.path)}): ${text}`;
  return `${entry.name}: ${text}`;
}

interface Props {
  readonly form: FormOf<typeof machineEditor>;
  readonly loading: boolean;
  readonly unapplied: readonly UnappliedRowErrors[];
}

export function SaveButton(props: Props) {
  const status = () => props.form.status().status;
  return (
    <div>
      <button type="submit" disabled={props.loading || status() === "submitting"}>Save machine</button>
      <p role="status">{saveText[status()]}</p>
      <Show when={status() === "rejected" && props.unapplied.length > 0}>
        <ul role="alert" aria-label="Errors without a field">
          <For each={props.unapplied}>{(entry) => <li>{explain(entry)}</li>}</For>
        </ul>
      </Show>
    </div>
  );
}
