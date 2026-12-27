import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import {
  define,
  each,
  field,
  pipe,
  type StateHandle,
  useFieldState,
  useForm,
  useRows,
  useTextRef,
  useWebSubmit,
  withFields,
  withRows,
} from "../index.js";

// The Compiler runs over this file and the adapter with `panicThreshold:
// "all_errors"`, so code that it bails out on fails the whole file.

const team = pipe(define, withFields, withRows)({
  fields: { name: field("Ada"), members: each({ id: field("") }, { keyOf: ({ id }) => id }) },
  defaultValues: { members: [{ id: "one" }, { id: "two" }] },
});

function NameInput({ handle }: { readonly handle: StateHandle<string> }) {
  const { value } = useFieldState(handle);
  return <input aria-label="name" ref={useTextRef(handle)} value={value} onChange={(event) => handle.setValue(event.target.value)} />;
}

function Team() {
  const form = useForm(team);
  const { formProps, submitProps } = useWebSubmit(form);
  const members = useRows(form.rows("members"));
  return (
    <form {...formProps}>
      <NameInput handle={form.field("name")} />
      <p>{members.length} members</p>
      <button {...submitProps()}>Save</button>
    </form>
  );
}

// The Compiler's output reads its memo cache as `$[n]`. Uncompiled code never does.
const compiled = /\$\[\d+\]/;

it("compiles the documented ways to bind a form", () => {
  for (const component of [NameInput, Team]) expect(String(component)).toMatch(compiled);
  render(<Team />);
  expect(screen.getByLabelText("name")).toHaveProperty("value", "Ada");
  expect(screen.getByText("2 members")).toBeTruthy();
});

// `useFieldState` and `useFieldPending` make nothing that the Compiler could memoize.
it("compiles the adapter's hooks", () => {
  for (const hook of [useForm, useRows, useTextRef, useWebSubmit]) expect(String(hook)).toMatch(compiled);
});
