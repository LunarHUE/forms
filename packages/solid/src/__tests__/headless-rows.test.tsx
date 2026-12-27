import { For } from "solid-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createFieldState,
  createForm,
  createRows,
  define,
  each,
  field,
  type FieldsetError,
  pipe,
  type Row,
  validate,
  withFields,
  withRows,
  withValidation,
} from "../index.js";
import { getAs, mount, settle, typeText } from "./dom.js";
import { createEffect } from "./solid.js";

// The rows of `createForm`, checked on a submit.

const members = each(
  { id: field(0), email: field("", validate((value: string) => (value ? undefined : { message: "Required" }))) },
  { keyOf: ({ id }) => id },
);
const fields = { title: field(""), members };
const start = { title: "Team", members: [{ id: 1, email: "a" }, { id: 2, email: "" }, { id: 3, email: "c" }] };

const onSubmit = vi.fn<(values: typeof start) => Promise<string>>();
const team = pipe(define, withFields, withRows, withValidation)({ fields, defaultValues: start, onSubmit });
const createTeam = () => createForm(team);
type TeamForm = ReturnType<typeof createTeam>;

beforeEach(() => {
  onSubmit.mockReset().mockResolvedValue("saved");
});

interface MemberRowProps {
  readonly form: TeamForm;
  readonly row: Row;
  readonly onLive: (change: 1 | -1) => void;
}

function MemberRow(props: MemberRowProps) {
  // Each row belongs to one form for good, so reading the props once is enough.
  const { form, row, onLive } = props;
  const rows = form.rows("members");
  const handle = rows.field(row, "email");
  const subscribe: typeof handle.subscribe = (listener) => {
    const stop = handle.subscribe(listener);
    onLive(1);
    return () => {
      onLive(-1);
      stop();
    };
  };
  const email = createFieldState({ ...handle, subscribe });
  const id = createFieldState(rows.field(row, "id"));
  return (
    <li>
      <input value={email().value} onInput={(event) => handle.setValue(event.currentTarget.value)} />
      <span>{`${id().value}: ${email().errors.map(({ message }) => message).join(", ")}`.trim()}</span>
    </li>
  );
}

function mountTeam() {
  let live = 0;
  let made: TeamForm | undefined;
  const { host, dispose } = mount(() => {
    const form = createTeam();
    made = form;
    const list = createRows(form.rows("members"));
    return (
      <section>
        <ul>
          <For each={list()}>{(row) => <MemberRow form={form} row={row} onLive={(change) => (live += change)} />}</For>
        </ul>
        <output>{form.status().status}</output>
      </section>
    );
  });
  if (!made) throw new Error("The form was not created.");
  const form = made;
  const rows = form.rows("members");
  return {
    form,
    rows,
    dispose,
    live: () => live,
    /** The row of the member with this id. */
    row(this: void, id: number): Row {
      const { items, rows: list } = rows.get();
      const row = list[items.findIndex((item) => item.id === id)];
      if (!row) throw new Error(`No member ${id}.`);
      return row;
    },
    inputs: () => [...host.querySelectorAll("input")],
    /** Each row's id and errors. */
    shown: () => [...host.querySelectorAll("span")].map(({ textContent }) => textContent),
    status: () => getAs(host, "output", HTMLElement).textContent,
    async submit(this: void) {
      const result = await form.submit();
      await settle();
      return result.status;
    },
  };
}

const untouched = ["1:", "2:", "3:"];

describe("rows", () => {
  it("keeps each row's element and subscription through a move, and drops those of a removed row", async () => {
    const { rows, row, inputs, shown, live } = mountTeam();
    expect([shown(), live()]).toEqual([untouched, 3]);
    const [a, b, c] = inputs();

    rows.move(row(3), 0);
    await settle();
    expect(shown()).toEqual(["3:", "1:", "2:"]);
    expect(inputs().map((input) => [a, b, c].indexOf(input))).toEqual([2, 0, 1]);
    expect(live()).toBe(3);

    const removed = row(1);
    rows.remove(removed);
    await settle();
    expect(shown()).toEqual(["3:", "2:"]);
    expect(inputs().map((input) => [a, b, c].indexOf(input))).toEqual([2, 1]);
    expect(live()).toBe(2);
    rows.set(removed, { id: 1, email: "late" });
    await settle();
    expect(shown()).toEqual(["3:", "2:"]);

    if (b) typeText(b, "b");
    await settle();
    expect(rows.get().items).toEqual([{ id: 3, email: "c" }, { id: 2, email: "b" }]);
    expect(inputs()[1]).toBe(b);
  });

  it("shows an effect the rows and their errors of each commit together, and none that roll back", async () => {
    const seen: string[] = [];
    let form: TeamForm | undefined;
    mount(() => {
      const made = createTeam();
      form = made;
      const state = createFieldState(made.field("members"));
      const rows = made.rows("members");
      const order = createRows(rows);
      createEffect(
        () => {
          const { value, errors }: { readonly value: readonly { readonly id: number }[]; readonly errors: readonly FieldsetError[] } = state();
          return `${value.map(({ id }) => id).join("")} ${order().map(({ id }) => id).join("")} ${errors.map(({ path }) => path?.join(".")).join()}`;
        },
        (text) => void seen.push(text),
      );
      return null;
    });
    await settle();
    await form?.submit();
    await settle();
    const rows = form?.rows("members");
    const second = rows?.get().rows[1];
    if (!form || !rows || !second) throw new Error("The form was not created.");
    const made = form;
    rows.move(second, 0);
    await settle();
    expect(() =>
      made.run(() => {
        rows.remove(second);
        throw new Error("stop");
      }),
    ).toThrow("stop");
    made.field("title").setValue("Crew");
    await settle();
    rows.remove(second);
    await settle();
    expect(seen).toEqual(["123 k0k1k2 ", "123 k0k1k2 members.1.email", "213 k1k0k2 members.0.email", "13 k0k2 "]);
  });
});

describe("errors", () => {
  it("move with their row after an invalid submit, and the correction saves the new order", async () => {
    const { form, rows, row, inputs, shown, status, submit } = mountTeam();
    expect(await submit()).toBe("invalid");
    expect([status(), shown()]).toEqual(["invalid", ["1:", "2: Required", "3:"]]);
    expect(onSubmit).not.toHaveBeenCalled();
    const invalid = inputs()[1];

    rows.move(row(2), 0);
    await settle();
    expect(shown()).toEqual(["2: Required", "1:", "3:"]);
    expect(inputs()[0]).toBe(invalid);
    // Replacing the whole array finds the rows by `keyOf`.
    form.field("members").setValue([{ id: 3, email: "c" }, { id: 1, email: "a" }, { id: 2, email: "" }]);
    await settle();
    expect(shown()).toEqual(["3:", "1:", "2: Required"]);
    expect(inputs()[2]).toBe(invalid);

    if (invalid) typeText(invalid, "b");
    expect(await submit()).toBe("succeeded");
    expect([status(), shown()]).toEqual(["succeeded", ["3:", "1:", "2:"]]);
    expect(onSubmit.mock.calls[0]?.[0].members).toEqual([{ id: 3, email: "c" }, { id: 1, email: "a" }, { id: 2, email: "b" }]);
  });

  it("go away with a removed row", async () => {
    const { form, rows, row, shown, submit } = mountTeam();
    await submit();
    rows.remove(row(2));
    await settle();
    expect(shown()).toEqual(["1:", "3:"]);
    expect(form.field("members").get().errors).toEqual([]);
    expect(await submit()).toBe("succeeded");
  });
});

it("reset clears the errors, keeps the rows that are still there and cancels the pending submission", async () => {
  const { form, rows, row, inputs, shown, status, live, submit } = mountTeam();
  await submit();
  const [a, b, c] = inputs();
  rows.move(row(3), 0);
  rows.remove(row(1));
  await settle();
  form.reset();
  await settle();
  expect([status(), shown(), live()]).toEqual(["idle", untouched, 3]);
  // The first is new.
  expect(inputs().map((input) => [a, b, c].indexOf(input))).toEqual([-1, 1, 2]);

  rows.remove(row(2));
  onSubmit.mockReturnValue(new Promise(() => {}));
  const pending = form.submit();
  await vi.waitFor(() => expect(onSubmit).toHaveBeenCalledOnce());
  form.reset();
  expect(await pending).toMatchObject({ status: "cancelled" });
  await settle();
  expect([status(), shown()]).toEqual(["idle", untouched]);
});

it("keeps two forms of one definition apart, also when one unmounts", async () => {
  const first = mountTeam();
  const second = mountTeam();
  await first.submit();
  first.rows.move(first.row(2), 0);
  await settle();
  expect(first.shown()).toEqual(["2: Required", "1:", "3:"]);
  expect([second.status(), second.shown()]).toEqual(["idle", untouched]);

  await second.submit();
  first.dispose();
  expect(second.live()).toBe(3);
  second.rows.move(second.row(3), 0);
  await settle();
  expect(second.shown()).toEqual(["3:", "1:", "2: Required"]);
});

it("lets go of the subscriptions and the pending submission on unmount", async () => {
  const { form, rows, row, live, dispose } = mountTeam();
  rows.remove(row(2));
  await settle();
  onSubmit.mockReturnValue(new Promise(() => {}));
  const pending = form.submit();
  await vi.waitFor(() => expect(onSubmit).toHaveBeenCalledOnce());
  dispose();
  expect(live()).toBe(0);
  expect(form.get().values.members.map(({ id }) => id)).toEqual([1, 3]);
  expect(await pending).toMatchObject({ status: "cancelled" });
  expect(await form.submit()).toMatchObject({ status: "cancelled" });
  expect(onSubmit).toHaveBeenCalledOnce();
});
