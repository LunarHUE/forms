import { describe, expect, it } from "vitest";
import { each } from "../fields/each.js";
import { field } from "../fields/field.js";
import { define } from "./define.js";
import { withFeatures, withHistory, withRebase, withStoreRebase } from "./feature-steps.js";
import { pipe } from "./pipe.js";
import { withBaselineOnSubmit } from "./with-baseline-on-submit.js";
import { withFields } from "./with-fields.js";
import { withRows } from "./with-rows.js";
import { rebaseRows } from "../features/rebase-rows.js";

const turns = async () => {
  for (let turn = 0; turn < 10; turn++) await Promise.resolve();
};

interface Address {
  city: string;
  zip: string;
}
interface Profile {
  name: string;
  email: string;
  address: Address;
}
const start: Profile = { name: "Ada", email: "a@x", address: { city: "London", zip: "1" } };

/** A form whose submissions wait for the test. */
function mountProfile() {
  const ends: (() => void)[] = [];
  const profile = withFeatures(
    define({ defaultValues: start, onSubmit: () => new Promise<void>((end) => { ends.push(end); }) }),
    withHistory(),
    withRebase(),
    withBaselineOnSubmit(),
  );
  const { form, connect } = profile["~mount"]();
  connect();
  return { form, end: (index: number) => ends[index]?.() };
}

const keepDirty = ({ dirty }: { readonly dirty: boolean }) => (dirty ? "keep" : "take");

describe("withBaselineOnSubmit", () => {
  it("makes the form clean, and later resets go to what was sent", async () => {
    const { form, end } = mountProfile();
    form.field("name").setValue("Grace");
    const { values } = form.get();
    const done = form.submit();
    await turns();
    form.field("email").setValue("g@x");
    end(0);
    await done;
    expect(form.get().baseline).toBe(values);
    expect(form.get().dirty).toEqual({ email: true });
    form.reset();
    expect(form.get().values).toEqual({ ...start, name: "Grace" });
  });

  it("keeps a baseline that a rebase moved during the submission", async () => {
    const { form, end } = mountProfile();
    form.field("name").setValue("Grace");
    const done = form.submit();
    await turns();
    // Another client changed the email. The server doesn't have the name yet.
    form.rebase({ ...start, email: "new@x" }, keepDirty);
    expect(form.get().values).toMatchObject({ name: "Grace", email: "new@x" });
    end(0);
    await done;
    const saved = { ...start, name: "Grace", email: "new@x" };
    expect(form.get()).toMatchObject({ values: saved, baseline: saved, dirty: {} });
    form.reset();
    expect(form.get().values).toEqual(saved);
  });

  it("merges an object key by key", async () => {
    const { form, end } = mountProfile();
    form.field("address").setValue({ city: "Oslo", zip: "1" });
    const done = form.submit();
    await turns();
    form.rebase({ ...start, address: { city: "London", zip: "2" } }, keepDirty);
    end(0);
    await done;
    expect(form.get()).toMatchObject({ values: { address: { city: "Oslo", zip: "2" } }, baseline: { address: { city: "Oslo", zip: "2" } }, dirty: {} });
  });

  it("prefers the newer copy where both changed the same place", async () => {
    const { form, end } = mountProfile();
    form.field("name").setValue("Grace");
    const done = form.submit();
    await turns();
    form.rebase({ ...start, name: "Edith" }, () => "take");
    end(0);
    await done;
    expect(form.get()).toMatchObject({ values: { name: "Edith" }, baseline: { name: "Edith" }, dirty: {} });
  });

  it("moves the whole baseline again with the next submission", async () => {
    const { form, end } = mountProfile();
    form.field("name").setValue("Grace");
    const first = form.submit();
    await turns();
    form.rebase({ ...start, name: "Edith" }, () => "keep");
    end(0);
    await first;
    expect(form.get().dirty).toEqual({ name: true });
    const second = form.submit();
    await turns();
    end(1);
    await second;
    expect(form.get()).toMatchObject({ baseline: { name: "Grace" }, dirty: {} });
  });

  it("keeps a store's change during the submission", async () => {
    let value = { title: "one", body: "a" };
    let end: (() => void) | undefined;
    const listeners = new Set<() => void>();
    const change = (next: typeof value) => {
      value = next;
      for (const listener of listeners) listener();
    };
    const note = withFeatures(
      define({ defaultValues: value, onSubmit: () => new Promise<void>((done) => { end = done; }) }),
      withStoreRebase({ get: () => value, set: change, subscribe: (listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; } }),
      withBaselineOnSubmit(),
    );
    const { form, connect } = note["~mount"]();
    connect();
    form.field("title").setValue("two");
    const done = form.submit();
    await turns();
    change({ ...value, body: "b" });
    end?.();
    await done;
    expect(form.get()).toMatchObject({ values: { title: "two", body: "b" }, baseline: { title: "two", body: "b" }, dirty: {} });
  });

  it("keeps rows, also when a rebase brings another array during the submission", async () => {
    let end: (() => void) | undefined;
    const team = withFeatures(
      pipe(define, withFields, withRows)({
        fields: { title: field("Team"), members: each({ id: field(""), name: field("") }, { keyOf: ({ id }) => id }) },
        defaultValues: { members: [{ id: "a", name: "Ada" }] },
        onSubmit: () => new Promise<void>((done) => { end = done; }),
      }),
      withRebase(rebaseRows),
      withBaselineOnSubmit(),
    );
    const { form, connect } = team["~mount"]();
    connect();
    form.field("title").setValue("Lab");
    const done = form.submit();
    await turns();
    const members = form.rows("members");
    const [ada] = members.get().rows;
    form.rebase({ title: "Team", members: [{ id: "b", name: "Bo" }, { id: "a", name: "Ada" }] }, keepDirty);
    end?.();
    await done;
    expect(form.get()).toMatchObject({ baseline: { title: "Lab", members: [{ id: "b" }, { id: "a" }] }, dirty: {} });
    expect(members.get().rows[1]).toBe(ada);
    if (!ada) throw new Error("No row.");
    expect(members.field(ada, "name").get().dirty).toBe(false);
  });
});
