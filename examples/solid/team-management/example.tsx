import { createForm, createRows, createSelection, handleSubmit } from "@lunarhue/forms-solid";
import { For, Show } from "solid-js";
import { team } from "./form.js";
import { Member } from "./member.js";

export function Example() {
  const form = createForm(team);
  const members = form.rows("members");
  const rows = createRows(members);
  // The array also has its rows' errors, whose paths are longer.
  const teamError = createSelection(form.field("members"), ({ errors }) => errors.find((error) => error.path?.length === 1)?.message);
  let addButton: HTMLButtonElement | undefined;

  const message = () => {
    const submission = form.status();
    if (submission.status === "submitting") return "Saving…";
    if (submission.status === "succeeded") return `Saved a team of ${submission.result}.`;
    if (submission.status === "invalid") return "Fix the errors above, then save again.";
    if (submission.status === "failed") return "Couldn't save the team. Try again.";
    return `${rows().length} ${rows().length === 1 ? "member" : "members"}`;
  };

  return (
    <form aria-label="Team members" novalidate onSubmit={handleSubmit(form)}>
      <ol>
        <For each={rows()}>
          {(row, index) => (
            <Member
              rows={members}
              row={row}
              index={index()}
              count={rows().length}
              onRemove={() => {
                members.remove(row);
                // The button that had the focus goes away with its row.
                addButton?.focus();
              }}
            />
          )}
        </For>
      </ol>
      <Show when={teamError() !== undefined}>
        <p role="alert">{teamError()}</p>
      </Show>
      <button ref={(element) => { addButton = element; }} type="button" onClick={() => members.append({ id: crypto.randomUUID() })}>Add member</button>
      <button type="submit">Save team</button>
      <p role="status">{message()}</p>
    </form>
  );
}
