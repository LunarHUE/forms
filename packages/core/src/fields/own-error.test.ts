import { expect, expectTypeOf, it, vi } from "vitest";
import { mountDefinition } from "../fixtures/mount.js";
import { define, each, field, fieldset, type FieldsetError, ownError, pipe, type Readable, select, withFields, withRows, withValidation } from "../index.js";

const address = fieldset({ city: field("") });
const contact = pipe(define, withFields, withRows, withValidation)({
  fields: { billing: fieldset({ address }), people: each({ address }) },
});

it("keeps the first direct error when a child changes", () => {
  const { form } = mountDefinition(contact);
  const billing = form.field("billing");
  const group = billing.field("address");
  const city = group.field("city");
  const selected = select(billing, ownError(billing));
  expectTypeOf(selected).toEqualTypeOf<Readable<FieldsetError | undefined>>();
  const listener = vi.fn<() => void>();
  selected.subscribe(listener);
  const direct = { message: "Incomplete", path: ["billing"] };
  const user = { message: "User" };
  billing.setErrors([{ message: "Child", path: ["billing", "address", "city"] }, direct, user]);
  expect(selected.get()).toBe(direct);
  expect(ownError(group)(group.get())).toBeUndefined();
  expect(ownError(city)(city.get())?.message).toBe("Child");
  group.setErrors({ message: "Group" });
  expect(ownError(group)(group.get())?.message).toBe("Group");
  expect(selected.get()).toBe(direct);
  expect(listener).toHaveBeenCalledTimes(1);
  billing.setErrors([{ message: "Other", path: ["people"] }, user]);
  expect(selected.get()).toBe(user);
  billing.setErrors([]);
  expect(selected.get()).toBeUndefined();
});

it("follows nested fieldsets when their row moves", () => {
  const { form } = mountDefinition(contact);
  const people = form.field("people");
  const rows = form.rows("people");
  rows.append();
  rows.append();
  const [first] = rows.get().rows;
  if (!first) throw new Error("No row.");
  const group = rows.field(first, "address");
  const city = group.field("city");
  city.setErrors({ message: "City" });
  expect(ownError(people)(people.get())).toBeUndefined();
  expect(ownError(group)(group.get())).toBeUndefined();
  group.setErrors({ message: "Group" });
  city.setErrors({ message: "City" });
  const before = group.get();
  rows.move(first, 1);
  expect(ownError(people)(people.get())).toBeUndefined();
  expect(ownError(group)(before)).toEqual({ message: "Group", path: ["people", 0, "address"] });
  expect(ownError(group)(group.get())).toEqual({ message: "Group", path: ["people", 1, "address"] });
  expect(ownError(city)(city.get())).toEqual({ message: "City", path: ["people", 1, "address", "city"] });
});
