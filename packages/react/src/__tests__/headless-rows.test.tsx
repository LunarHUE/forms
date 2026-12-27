import { act, fireEvent, render, screen } from "@testing-library/react";
import { Activity, useEffect, useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { defineForm } from "../../../core/src/define/definition.js";
import { fieldRows, type RowsForm } from "../../../core/src/define/field-rows.js";
import { pipe } from "../../../core/src/define/pipe.js";
import { withFields } from "../../../core/src/define/with-fields.js";
import { withOutput } from "../../../core/src/define/with-output.js";
import { each } from "../../../core/src/fields/each.js";
import { field, validate } from "../../../core/src/fields/field.js";
import type { Row } from "../../../core/src/fields/rows.js";
import { createSubmissionEngine } from "../../../core/src/submission/engine.js";
import { useFieldsForm, useFieldState, useRows, useSubmitStatus } from "./headless.js";
import { type Commits, settle, useCommits } from "./helpers.js";

// The rows of `mountFields`, through the adapter in test/headless.tsx.
// Testing Library renders everything here under StrictMode.

const members = each(
  { id: field(0), email: field("", validate((value: string) => (value ? undefined : { message: "Required" }))) },
  { keyOf: ({ id }) => id },
);
const fields = { title: field(""), members };
const start = { title: "Team", members: [{ id: 1, email: "a" }, { id: 2, email: "" }, { id: 3, email: "c" }] };

const onSubmit = vi.fn<(values: typeof start) => Promise<string>>();
const onStale = vi.fn<(row: Row) => void>();
const commits: Commits = new Map();
/** The form of each team, by label. */
const forms = new Map<string, TeamForm>();
/** Live subscriptions of `MemberRow`s to the array. */
let live = 0;

const team = pipe(defineForm, withFields, withOutput)({ fields, defaultValues: start, onSubmit });
type TeamForm = RowsForm<typeof fields, string>["form"];

beforeEach(() => {
  onSubmit.mockReset().mockResolvedValue("saved");
  onStale.mockReset();
  commits.clear();
  forms.clear();
  live = 0;
});

interface MemberRowProps {
  readonly form: TeamForm;
  readonly row: Row;
}

/** The members' handle, counting its subscriptions in `live`. */
function countSubscriptions(form: TeamForm): ReturnType<typeof form.field<"members">> {
  const source = form.field("members");
  return {
    ...source,
    subscribe(listener) {
      live++;
      const stop = source.subscribe(listener);
      return () => {
        live--;
        stop();
      };
    },
  };
}

/** Finds its own item and errors, so it also renders on commits its parent hasn't rendered yet. */
function MemberRow({ form, row }: MemberRowProps) {
  const [handle] = useState(() => countSubscriptions(form));
  const rows = form.rows("members");
  const list = useRows(form.field("members"), rows);
  const { errors } = useFieldState(handle);
  const index = list.rows.indexOf(row);
  const item = list.items[index];
  if (!item) return null;
  return (
    <li>
      <input
        aria-label={`email ${item.id}`}
        data-errors={errors.flatMap(({ message, path }) => (path?.[1] === index ? [message] : [])).join(", ")}
        value={item.email}
        onChange={(event) => rows.set(row, { ...item, email: event.target.value })}
      />
      <button type="button" onClick={() => rows.move(row, 0)}>{`first ${item.id}`}</button>
      <button type="button" onClick={() => rows.remove(row)}>{`remove ${item.id}`}</button>
    </li>
  );
}

function Members({ form, label }: { readonly form: TeamForm; readonly label: string }) {
  useCommits(commits, `${label} members`);
  const { rows } = useRows(form.field("members"), form.rows("members"));
  return <ul>{rows.map((row) => <MemberRow key={row.id} form={form} row={row} />)}</ul>;
}

function Team(props: { readonly label?: string }) {
  const label = props.label ?? "team";
  const form = useFieldsForm({ definition: team, engine: createSubmissionEngine, rows: fieldRows({ onStale }) });
  const { status } = useSubmitStatus(form);
  useEffect(() => {
    forms.set(label, form);
  }, [form, label]);
  return (
    <section aria-label={label}>
      <Members form={form} label={label} />
      <output>{status}</output>
    </section>
  );
}

const page = (mode: "visible" | "hidden") => <Activity mode={mode}><Team /></Activity>;

/** What is on screen in one team. */
function view(label = "team") {
  const section = screen.getByLabelText(label);
  const inputs = [...section.querySelectorAll("input")];
  return {
    inputs,
    /** Each row's id and value, then its errors. */
    rows: inputs.map((input) => `${input.getAttribute("aria-label") ?? ""}=${input.value} ${input.dataset["errors"] ?? ""}`.trim()),
    status: section.querySelector("output")?.textContent,
    click(name: string) {
      const button = [...section.querySelectorAll("button")].find(({ textContent }) => textContent === name);
      if (!button) throw new Error(`No button ${name}.`);
      fireEvent.click(button);
    },
  };
}

function current(label = "team"): TeamForm {
  const form = forms.get(label);
  if (!form) throw new Error(`No form ${label} is mounted.`);
  return form;
}

async function submit(label = "team") {
  await act(async () => {
    void current(label).submit();
    await settle();
  });
}

const untouched = ["email 1=a", "email 2=", "email 3=c"];
const refused = ["email 1=a", "email 2= Required", "email 3=c"];

describe("rows", () => {
  it("keeps each row's element and subscription through a move, and drops those of a removed row", () => {
    render(<Team />);
    expect(view().rows).toEqual(untouched);
    expect(live).toBe(3);
    const [a, b, c] = view().inputs;

    view().click("first 3");
    expect(view().rows).toEqual(["email 3=c", "email 1=a", "email 2="]);
    expect(view().inputs).toEqual([c, a, b]);
    expect(view().inputs[0]).toBe(c);
    expect(live).toBe(3);
    expect(onStale).not.toHaveBeenCalled();

    const removed = current().rows("members").get().rows[1];
    view().click("remove 1");
    expect(view().inputs[0]).toBe(c);
    expect(view().inputs[1]).toBe(b);
    expect(view().inputs).toHaveLength(2);
    expect(live).toBe(2);
    expect(onStale.mock.calls).toEqual([[removed]]);

    fireEvent.change(screen.getByLabelText("email 2"), { target: { value: "b" } });
    expect(view().rows).toEqual(["email 3=c", "email 2=b"]);
    expect(view().inputs[1]).toBe(b);
  });

  it("renders the list once per commit, and not for another field or a rolled back move", () => {
    render(<Team />);
    const form = current();
    const rows = form.rows("members");
    const [first, second] = rows.get().rows;
    if (!first || !second) throw new Error("The rows are missing.");
    commits.clear();
    act(() => form.field("title").setValue("Crew"));
    expect(() =>
      act(() =>
        form.run(() => {
          rows.move(second, 0);
          throw new Error("stop");
        }),
      ),
    ).toThrow("stop");
    expect(commits.get("team members")).toBeUndefined();
    expect(view().rows).toEqual(untouched);

    act(() =>
      form.run(() => {
        rows.move(second, 0);
        rows.remove(first);
      }),
    );
    expect(commits.get("team members")).toBe(1);
    expect(view().rows).toEqual(["email 2=", "email 3=c"]);
  });
});

describe("errors", () => {
  it("move with their row after an invalid submit, and the correction saves the new order", async () => {
    render(<Team />);
    await submit();
    expect([view().status, view().rows]).toEqual(["invalid", refused]);
    expect(onSubmit).not.toHaveBeenCalled();
    const invalid = view().inputs[1];

    view().click("first 2");
    expect(view().rows).toEqual(["email 2= Required", "email 1=a", "email 3=c"]);
    expect(view().inputs[0]).toBe(invalid);
    // Replacing the whole array finds the rows by `keyOf`.
    act(() => current().field("members").setValue([{ id: 3, email: "c" }, { id: 1, email: "a" }, { id: 2, email: "" }]));
    expect(view().rows).toEqual(["email 3=c", "email 1=a", "email 2= Required"]);
    expect(view().inputs[2]).toBe(invalid);

    fireEvent.change(screen.getByLabelText("email 2"), { target: { value: "b" } });
    await submit();
    expect([view().status, view().rows]).toEqual(["succeeded", ["email 3=c", "email 1=a", "email 2=b"]]);
    expect(onSubmit.mock.calls[0]?.[0].members).toEqual([{ id: 3, email: "c" }, { id: 1, email: "a" }, { id: 2, email: "b" }]);
  });

  it("go away with a removed row", async () => {
    render(<Team />);
    await submit();
    view().click("remove 2");
    expect(view().rows).toEqual(["email 1=a", "email 3=c"]);
    expect(current().field("members").get().errors).toEqual([]);
    await submit();
    expect(view().status).toBe("succeeded");
  });
});

it("reset clears the errors, keeps the rows that are still there and cancels the pending submission", async () => {
  render(<Team />);
  await submit();
  const [a, b, c] = view().inputs;
  view().click("first 3");
  view().click("remove 1");
  act(() => current().reset());
  expect([view().status, view().rows]).toEqual(["idle", untouched]);
  expect(view().inputs[0]).not.toBe(a);
  expect(view().inputs[1]).toBe(b);
  expect(view().inputs[2]).toBe(c);
  expect(live).toBe(3);

  view().click("remove 2");
  onSubmit.mockReturnValue(new Promise(() => {}));
  await submit();
  expect(view().status).toBe("submitting");
  const pending = current().submit();
  act(() => current().reset());
  expect(await pending).toMatchObject({ status: "cancelled" });
  expect([view().status, view().rows]).toEqual(["idle", untouched]);
});

it("keeps two forms of one definition apart", async () => {
  const { rerender } = render(<><Team key="one" label="one" /><Team key="two" label="two" /></>);
  await submit("one");
  commits.clear();
  view("one").click("first 2");
  expect(view("one").rows).toEqual(["email 2= Required", "email 1=a", "email 3=c"]);
  expect([view("two").status, view("two").rows]).toEqual(["idle", untouched]);
  expect(commits.get("two members")).toBeUndefined();

  await submit("two");
  rerender(<Team key="two" label="two" />);
  expect(live).toBe(3);
  view("two").click("first 3");
  expect(view("two").rows).toEqual(["email 3=c", "email 1=a", "email 2= Required"]);
});

describe("lifecycle", () => {
  it("drops every subscription on unmount, cancels the submission and starts over on a remount", async () => {
    const { rerender } = render(<Team key="first" />);
    view().click("remove 2");
    onSubmit.mockReturnValue(new Promise(() => {}));
    await submit();
    const form = current();
    const pending = form.submit();
    rerender(<p>gone</p>);
    expect(live).toBe(0);
    expect(await pending).toMatchObject({ status: "cancelled" });
    expect(await form.submit()).toMatchObject({ status: "cancelled" });

    rerender(<Team key="second" />);
    expect(current()).not.toBe(form);
    expect([view().status, view().rows]).toEqual(["idle", untouched]);
    expect(live).toBe(3);
  });

  it("keeps the rows and their errors while an Activity hides the form", async () => {
    const { rerender } = render(page("visible"));
    await submit();
    const invalid = view().inputs[1];
    const rows = current().rows("members");
    const row = rows.get().rows[1];
    if (!row) throw new Error("The row is missing.");
    rerender(page("hidden"));
    expect(live).toBe(0);
    act(() => rows.move(row, 0));

    rerender(page("visible"));
    expect(live).toBe(3);
    expect(view().rows).toEqual(["email 2= Required", "email 1=a", "email 3=c"]);
    expect(view().inputs[0]).toBe(invalid);
    expect(rows.get().rows[0]).toBe(row);
    expect(onStale).not.toHaveBeenCalled();
  });
});
