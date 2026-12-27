import { type FieldView, type FormError, type FormOf, type Row, type RowFieldHandle, textProps, type TextFieldView, useFieldState } from "@lunarhue/forms-react";
import type { Role, team } from "./form.js";

interface TextFieldProps {
  readonly field: TextFieldView & { readonly errors: readonly FormError[] };
  readonly label: string;
  readonly type?: "text" | "email";
}

function TextField({ field, label, type = "text" }: TextFieldProps) {
  const error = field.errors[0];
  return (
    <div>
      <label htmlFor={field.id}>{label}</label>
      <input {...textProps(field)} type={type} />
      {error && <p id={field.errorId} role="alert">{error.message}</p>}
    </div>
  );
}

const roles: readonly Role[] = ["admin", "editor", "viewer"];

function RoleField({ field }: { readonly field: FieldView<RowFieldHandle<Role>> }) {
  return (
    <div>
      <label htmlFor={field.id}>Role</label>
      <select
        id={field.id}
        value={field.value}
        onChange={(event) => {
          const role = roles.find((option) => option === event.target.value);
          if (role) field.setValue(role);
        }}
      >
        {roles.map((role) => <option key={role} value={role}>{role}</option>)}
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

export function Member({ form, row, index, count, onRemove }: MemberProps) {
  const rows = form.rows("members");
  const { value: name } = useFieldState(rows.field(row, "name"));
  const label = name.trim() || `member ${index + 1}`;
  return (
    <li>
      <fieldset>
        <legend>Member {index + 1}</legend>
        <form.Field field={rows.field(row, "name")}>{(field) => <TextField field={field} label="Name" />}</form.Field>
        <form.Field field={rows.field(row, "email")}>{(field) => <TextField field={field} label="Email" type="email" />}</form.Field>
        <form.Field field={rows.field(row, "role")}>{(field) => <RoleField field={field} />}</form.Field>
        {/* Not `disabled`, which would drop the focus when the row reaches an end. `move` stops there by itself. */}
        <button type="button" aria-label={`Move ${label} up`} aria-disabled={index === 0} onClick={() => rows.move(row, index - 1)}>Up</button>
        <button type="button" aria-label={`Move ${label} down`} aria-disabled={index === count - 1} onClick={() => rows.move(row, index + 1)}>Down</button>
        <button type="button" aria-label={`Remove ${label}`} onClick={onRemove}>Remove</button>
      </fieldset>
    </li>
  );
}
