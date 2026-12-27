import { handleSubmit, useForm, useRows, useSelector, useSubmitStatus } from "@lunarhue/forms-react";
import { useRef } from "react";
import { team } from "./form.js";
import { Member } from "./member.js";

export function Example() {
  const form = useForm(team);
  const members = form.rows("members");
  const rows = useRows(members);
  // The array also has its rows' errors, whose paths are longer.
  const teamError = useSelector(form.field("members"), ({ errors }) => errors.find((error) => error.path?.length === 1)?.message);
  const submission = useSubmitStatus(form);
  const addButton = useRef<HTMLButtonElement>(null);

  let message = `${rows.length} ${rows.length === 1 ? "member" : "members"}`;
  if (submission.status === "submitting") message = "Saving…";
  else if (submission.status === "succeeded") message = `Saved a team of ${submission.result}.`;
  else if (submission.status === "invalid") message = "Fix the errors above, then save again.";
  else if (submission.status === "failed") message = "Couldn't save the team. Try again.";

  return (
    <form aria-label="Team members" noValidate onSubmit={handleSubmit(form)}>
      <ol>
        {rows.map((row, index) => (
          <Member
            key={row.id}
            rows={members}
            row={row}
            index={index}
            count={rows.length}
            onRemove={() => {
              members.remove(row);
              // The button that had the focus goes away with its row.
              addButton.current?.focus();
            }}
          />
        ))}
      </ol>
      {teamError && <p role="alert">{teamError}</p>}
      <button ref={addButton} type="button" onClick={() => members.append({ id: crypto.randomUUID() })}>Add member</button>
      <button type="submit">Save team</button>
      <p role="status">{message}</p>
    </form>
  );
}
