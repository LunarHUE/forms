import { createFieldState, type EachRows, errorId, fieldId, type Row, type RowFieldHandle } from "@lunarhue/forms-solid";
import { For, Show } from "solid-js";
import type { members, Role } from "./form.js";

interface TextFieldProps {
  readonly handle: RowFieldHandle<string>;
  readonly id: string;
  readonly label: string;
  readonly type?: "text" | "email";
}

function TextField(props: TextFieldProps) {
  // `For` never gives a member another row, so the handle stays the same.
  const { handle } = props;
  const state = createFieldState(handle);
  const error = () => state().errors[0]?.message;
  return (
    <div>
      <label for={props.id}>{props.label}</label>
      <input
        id={props.id}
        type={props.type ?? "text"}
        value={state().value}
        aria-invalid={error() === undefined ? undefined : "true"}
        aria-describedby={error() === undefined ? undefined : errorId(props.id)}
        onInput={(event) => handle.setValue(event.currentTarget.value)}
        onBlur={() => handle.setTouched()}
      />
      <Show when={error() !== undefined}>
        <p id={errorId(props.id)} role="alert">{error()}</p>
      </Show>
    </div>
  );
}

const roles: readonly Role[] = ["admin", "editor", "viewer"];

function RoleField(props: { readonly handle: RowFieldHandle<Role>; readonly id: string }) {
  const { handle } = props;
  const state = createFieldState(handle);
  return (
    <div>
      <label for={props.id}>Role</label>
      <select
        id={props.id}
        onChange={(event) => {
          const { value } = event.currentTarget;
          const role = roles.find((option) => option === value);
          if (role) handle.setValue(role);
        }}
      >
        <For each={roles}>{(role) => <option value={role} selected={role === state().value}>{role}</option>}</For>
      </select>
    </div>
  );
}

interface MemberProps {
  readonly rows: EachRows<typeof members>;
  readonly row: Row;
  readonly index: number;
  readonly count: number;
  readonly onRemove: () => void;
}

export function Member(props: MemberProps) {
  // As above, these stay the same.
  const { rows, row } = props;
  const id = (key: string) => fieldId("team", ["members", row.id, key]);
  const name = createFieldState(rows.field(row, "name"));
  const label = () => name().value.trim() || `member ${props.index + 1}`;
  return (
    <li>
      <fieldset>
        <legend>Member {props.index + 1}</legend>
        <TextField handle={rows.field(row, "name")} id={id("name")} label="Name" />
        <TextField handle={rows.field(row, "email")} id={id("email")} label="Email" type="email" />
        <RoleField handle={rows.field(row, "role")} id={id("role")} />
        {/* Not `disabled`, which would drop the focus when the row reaches an end. `move` stops there by itself. */}
        <button type="button" aria-label={`Move ${label()} up`} aria-disabled={props.index === 0 ? "true" : undefined} onClick={() => rows.move(row, props.index - 1)}>Up</button>
        <button type="button" aria-label={`Move ${label()} down`} aria-disabled={props.index === props.count - 1 ? "true" : undefined} onClick={() => rows.move(row, props.index + 1)}>Down</button>
        <button type="button" aria-label={`Remove ${label()}`} onClick={() => props.onRemove()}>Remove</button>
      </fieldset>
    </li>
  );
}
