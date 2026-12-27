import { createFieldState, type FieldView, type FormError, type FormOf, type Row, type RowFieldHandle, textProps, type TextFieldView } from "@lunarhue/forms-solid";
import { For, Show } from "solid-js";
import type { Role, team } from "./form.js";

interface TextFieldProps {
  readonly field: TextFieldView & { readonly errors: readonly FormError[] };
  readonly label: string;
  readonly type?: "text" | "email";
}

function TextField(props: TextFieldProps) {
  return (
    <div>
      <label for={props.field.id}>{props.label}</label>
      <input {...textProps(props.field)} type={props.type ?? "text"} />
      <Show when={props.field.errors.length > 0}>
        <p id={props.field.errorId} role="alert">{props.field.errors[0]?.message}</p>
      </Show>
    </div>
  );
}

const roles: readonly Role[] = ["admin", "editor", "viewer"];

function RoleField(props: { readonly field: FieldView<RowFieldHandle<Role>> }) {
  return (
    <div>
      <label for={props.field.id}>Role</label>
      <select
        id={props.field.id}
        onChange={(event) => {
          const { value } = event.currentTarget;
          const role = roles.find((option) => option === value);
          if (role) props.field.setValue(role);
        }}
      >
        <For each={roles}>{(role) => <option value={role} selected={role === props.field.value}>{role}</option>}</For>
      </select>
    </div>
  );
}

interface MemberProps {
  readonly form: FormOf<typeof team>;
  readonly row: Row;
  readonly index: number;
  readonly count: number;
  readonly onRemove: () => void;
}

export function Member(props: MemberProps) {
  // `For` never gives a member another row, so these stay the same.
  const { form, row } = props;
  const rows = form.rows("members");
  const name = createFieldState(rows.field(row, "name"));
  const label = () => name().value.trim() || `member ${props.index + 1}`;
  return (
    <li>
      <fieldset>
        <legend>Member {props.index + 1}</legend>
        <form.Field field={rows.field(row, "name")}>{(field) => <TextField field={field} label="Name" />}</form.Field>
        <form.Field field={rows.field(row, "email")}>{(field) => <TextField field={field} label="Email" type="email" />}</form.Field>
        <form.Field field={rows.field(row, "role")}>{(field) => <RoleField field={field} />}</form.Field>
        {/* Not `disabled`, which would drop the focus when the row reaches an end. `move` stops there by itself. */}
        <button type="button" aria-label={`Move ${label()} up`} aria-disabled={props.index === 0 ? "true" : undefined} onClick={() => rows.move(row, props.index - 1)}>Up</button>
        <button type="button" aria-label={`Move ${label()} down`} aria-disabled={props.index === props.count - 1 ? "true" : undefined} onClick={() => rows.move(row, props.index + 1)}>Down</button>
        <button type="button" aria-label={`Remove ${label()}`} onClick={() => props.onRemove()}>Remove</button>
      </fieldset>
    </li>
  );
}
