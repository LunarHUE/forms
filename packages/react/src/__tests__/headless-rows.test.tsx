import { act, fireEvent, render, screen } from "@testing-library/react";
import { Activity, useEffect, useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  define,
  each,
  field,
  pipe,
  type Row,
  type RowFieldHandle,
  useFieldState,
  useForm,
  useRows,
  useSubmitStatus,
  validate,
  withFields,
  withRows,
  withValidation,
} from "../index.js";
import { type Commits, settle, useCommits } from "./helpers.js";

// The rows of `useForm`, checked on a submit.
// Testing Library renders everything here under StrictMode.

const members = each(
  { id: field(0), email: field("", validate((value: string) => (value ? undefined : { message: "Required" }))) },
  { keyOf: ({ id }) => id },
);
const fields = { title: field(""), members };
const start = { title: "Team", members: [{ id: 1, email: "a" }, { id: 2, email: "" }, { id: 3, email: "c" }] };

const onSubmit = vi.fn<(values: typeof start) => Promise<string>>();
const commits: Commits = new Map();
/** The form of each team, by label. */
const forms = new Map<string, TeamForm>();
/** Live subscriptions of `MemberRow`s, one each. */
let live = 0;

const team = pipe(define, withFields, withRows, withValidation)({ fields, defaultValues: start, onSubmit });
const useTeam = () => useForm(team);
type TeamForm = ReturnType<typeof useTeam>;

beforeEach(() => {
  onSubmit.mockReset().mockResolvedValue("saved");
  commits.clear();
  forms.clear();
  live = 0;
});

interface MemberRowProps {
  readonly form: TeamForm;
  readonly row: Row;
}

/** `source`, counting its subscriptions in `live`. */
function countSubscriptions(source: RowFieldHandle<string>): RowFieldHandle<string> {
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

function MemberRow({ form, row }: MemberRowProps) {
  const rows = form.rows("members");
  const [email] = useState(() => countSubscriptions(rows.field(row, "email")));
  const { value, errors } = useFieldState(email);
  const { value: id } = useFieldState(rows.field(row, "id"));
  return (
    <li>
      <input
        aria-label={`email ${id}`}
        data-errors={errors.map(({ message }) => message).join(", ")}
        value={value}
        onChange={(event) => email.setValue(event.target.value)}
      />
      <button type="button" onClick={() => rows.move(row, 0)}>{`first ${id}`}</button>
      <button type="button" onClick={() => rows.remove(row)}>{`remove ${id}`}</button>
    </li>
  );
}

function Members({ form, label }: { readonly form: TeamForm; readonly label: string }) {
  useCommits(commits, `${label} members`);
  const rows = useRows(form.rows("members"));
  return <ul>{rows.map((row) => <MemberRow key={row.id} form={form} row={row} />)}</ul>;
}

function Team(props: { readonly label?: string }) {
  const label = props.label ?? "team";
  const form = useTeam();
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

    const rows = current().rows("members");
    const removed = rows.get().rows[1];
    if (!removed) throw new Error("The row is missing.");
    view().click("remove 1");
    expect(view().inputs[0]).toBe(c);
    expect(view().inputs[1]).toBe(b);
    expect(view().inputs).toHaveLength(2);
    expect(live).toBe(2);
    act(() => rows.set(removed, { id: 1, email: "late" }));
    expect(view().rows).toEqual(["email 3=c", "email 2="]);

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
  });
});
