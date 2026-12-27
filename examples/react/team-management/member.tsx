import { type EachRows, errorId, fieldId, type Row, type RowFieldHandle, useFieldState } from "@lunarhue/forms-react";
import type { members, Role } from "./form.js";

interface TextFieldProps {
  readonly handle: RowFieldHandle<string>;
  readonly id: string;
  readonly label: string;
  readonly type?: "text" | "email";
}

function TextField({ handle, id, label, type = "text" }: TextFieldProps) {
  const { value, errors } = useFieldState(handle);
  const error = errors[0];
  return (
    <div>
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        type={type}
        value={value}
        aria-invalid={error !== undefined}
        aria-describedby={error && errorId(id)}
        onChange={(event) => handle.setValue(event.target.value)}
        onBlur={() => handle.setTouched()}
      />
      {error && <p id={errorId(id)} role="alert">{error.message}</p>}
    </div>
  );
}

const roles: readonly Role[] = ["admin", "editor", "viewer"];

function RoleField({ handle, id }: { readonly handle: RowFieldHandle<Role>; readonly id: string }) {
  const { value } = useFieldState(handle);
  return (
    <div>
      <label htmlFor={id}>Role</label>
      <select
        id={id}
        value={value}
        onChange={(event) => {
          const role = roles.find((option) => option === event.target.value);
          if (role) handle.setValue(role);
        }}
      >
        {roles.map((role) => <option key={role} value={role}>{role}</option>)}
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

export function Member({ rows, row, index, count, onRemove }: MemberProps) {
  const id = (key: string) => fieldId("team", ["members", row.id, key]);
  const { value: name } = useFieldState(rows.field(row, "name"));
  const label = name.trim() || `member ${index + 1}`;
  return (
    <li>
      <fieldset>
        <legend>Member {index + 1}</legend>
        <TextField handle={rows.field(row, "name")} id={id("name")} label="Name" />
        <TextField handle={rows.field(row, "email")} id={id("email")} label="Email" type="email" />
        <RoleField handle={rows.field(row, "role")} id={id("role")} />
        {/* Not `disabled`, which would drop the focus when the row reaches an end. `move` stops there by itself. */}
        <button type="button" aria-label={`Move ${label} up`} aria-disabled={index === 0} onClick={() => rows.move(row, index - 1)}>Up</button>
        <button type="button" aria-label={`Move ${label} down`} aria-disabled={index === count - 1} onClick={() => rows.move(row, index + 1)}>Down</button>
        <button type="button" aria-label={`Remove ${label}`} onClick={onRemove}>Remove</button>
      </fieldset>
    </li>
  );
}
