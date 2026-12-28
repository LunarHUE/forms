import { describe, expect, it, vi } from "vitest";
import { define } from "../define/define.js";
import { fieldTiming } from "../define/field-timing.js";
import { pipe } from "../define/pipe.js";
import { withFields } from "../define/with-fields.js";
import { withRowErrors } from "../define/with-row-errors.js";
import { withRows } from "../define/with-rows.js";
import { withReject } from "../define/with-submission.js";
import { withTimedValidation, withValidation } from "../define/with-validation.js";
import { withFeatures, withHistory } from "../define/feature-steps.js";
import { mountDefinition } from "../fixtures/mount.js";
import { defaultFactory } from "./default-factory.js";
import { each } from "./each.js";
import { field, validate } from "./field.js";
import { fieldset } from "./fieldset.js";

const required = (value: string) => (value ? undefined : { message: "Required" });
const address = fieldset({ street: field("Main"), city: field("Oslo", validate(required)), geo: fieldset({ lat: field(1), lng: field(2) }), spot: field({ x: 0, y: 0 }) });
/** For forms that never validate. */
const unchecked = fieldset({ ...address, city: field("Oslo") });
const contact = withFields(define)({ fields: { name: field("Ada"), address: unchecked, plain: field({ a: 1 }) } });

interface LooseGroup {
  readonly key: string;
  field(this: void, name: string): LooseGroup;
  get(this: void): { readonly errors: readonly unknown[] };
  setValue(this: void, value: unknown): void;
  setErrors(this: void, error: { message: string }): void;
}

describe("nested field handles", () => {
  it("keeps nested handles when a spread extends a reusable fieldset", () => {
    const base = fieldset({ city: field("Oslo") });
    const billing = { ...base, city: field("Paris"), zip: field("") };
    const { form } = mountDefinition(withFields(define)({ fields: { base, billing } }));
    form.field("billing").field("zip").setValue("75001");
    expect(form.get().values).toStrictEqual({ base: { city: "Oslo" }, billing: { city: "Paris", zip: "75001" } });
  });

  it("read and write a field at any depth, and keep the other values", () => {
    const { form } = mountDefinition(contact);
    const group = form.field("address");
    const lat = group.field("geo").field("lat");
    expect(form.field("address")).toBe(group);
    expect(group.field("geo").field("lat")).toBe(lat);
    expect([lat.key, lat.get()]).toEqual(["lat", { value: 1, dirty: false, touched: false, errors: [] }]);
    const { spot } = group.get().value;
    lat.setValue(5);
    lat.setValue((previous) => previous + 1);
    expect(lat.get()).toMatchObject({ value: 6, dirty: true });
    expect(group.field("geo").get().dirty).toBe(true);
    expect(group.field("city").get().dirty).toBe(false);
    expect(form.get().values.address).toEqual({ street: "Main", city: "Oslo", geo: { lat: 6, lng: 2 }, spot: { x: 0, y: 0 } });
    expect(form.get().values.address.spot).toBe(spot);
    lat.setValue(1);
    expect(form.get().dirty).toEqual({});
  });

  it("stop at a field whose value is an object", () => {
    const { form } = mountDefinition(contact);
    expect(form.field("plain")).not.toHaveProperty("field");
    const spot = form.field("address").field("spot");
    expect(spot).not.toHaveProperty("field");
    spot.setValue({ x: 3 });
    expect(spot.get().value).toEqual({ x: 3, y: 0 });
    spot.setValue({ x: 1, y: 1 }, { replace: true });
    expect(spot.get().value).toEqual({ x: 1, y: 1 });
  });

  it("wake only the listeners of what changed", () => {
    const { form } = mountDefinition(contact);
    const group = form.field("address");
    const [city, geo, lat] = [vi.fn<() => void>(), vi.fn<() => void>(), vi.fn<() => void>()];
    group.field("city").subscribe(city);
    group.field("geo").subscribe(geo);
    const stop = group.field("geo").field("lat").subscribe(lat);
    group.field("geo").field("lng").setValue(9);
    form.field("name").setValue("Grace");
    expect([city, geo, lat].map((listener) => listener.mock.calls.length)).toEqual([0, 1, 0]);
    group.setValue({ geo: { lat: 7, lng: 9 } });
    expect([city, geo, lat].map((listener) => listener.mock.calls.length)).toEqual([0, 2, 1]);
    stop();
    group.field("geo").field("lat").setValue(8);
    expect(lat).toHaveBeenCalledTimes(1);
  });

  it("keep a state's identity until it changes, through a rolled back run too", () => {
    const { form } = mountDefinition(contact);
    const city = form.field("address").field("city");
    const before = city.get();
    form.field("address").field("street").setValue("Side");
    expect(city.get()).toBe(before);
    expect(() => form.run(() => {
      city.setValue("Bergen");
      expect(city.get().value).toBe("Bergen");
      city.setValue("Bodø");
      expect(city.get().value).toBe("Bodø");
      throw new Error("abort");
    })).toThrow("abort");
    expect(city.get()).toBe(before);
    city.setValue("Bergen");
    expect(city["~initial"]?.()).toBe(before);
  });

  it("have a touched flag of their own, which a run and a reset take back", () => {
    const { form } = mountDefinition(contact);
    const group = form.field("address");
    const city = group.field("city");
    const listener = vi.fn<() => void>();
    city.subscribe(listener);
    expect(() => form.run(() => { city.setTouched(); throw new Error("abort"); })).toThrow("abort");
    expect(city.get().touched).toBe(false);
    city.setTouched();
    city.setTouched();
    expect([city.get().touched, group.get().touched, group.field("street").get().touched]).toEqual([true, false, false]);
    expect(listener).toHaveBeenCalledTimes(1);
    form.reset();
    expect(city.get().touched).toBe(false);
  });

  it("put errors on the fieldset with a path, and an edit clears only the field's own", () => {
    const { form } = mountDefinition(contact);
    const group = form.field("address");
    const [city, street, geo] = [group.field("city"), group.field("street"), group.field("geo")];
    group.setErrors({ message: "Unknown address" });
    city.setErrors({ message: "Bad city" });
    street.setErrors({ message: "Bad street" });
    geo.field("lat").setErrors([{ message: "Bad lat" }]);
    expect(group.get().errors).toHaveLength(4);
    expect(city.get().errors).toEqual([{ message: "Bad city", path: ["address", "city"] }]);
    expect(geo.get().errors).toEqual([{ message: "Bad lat", path: ["address", "geo", "lat"] }]);
    city.setErrors([{ message: "Worse" }]);
    expect(city.get().errors).toEqual([{ message: "Worse", path: ["address", "city"] }]);
    city.setValue("Bergen", { edited: false });
    expect(group.get().errors).toHaveLength(4);
    city.setValue("Tromsø");
    // The error of the fieldset goes too, as in any edit of it.
    expect(group.get().errors.map(({ message }) => message)).toEqual(["Bad street", "Bad lat"]);
    geo.setValue({ lng: 4 });
    expect(group.get().errors.map(({ message }) => message)).toEqual(["Bad street"]);
    group.setErrors([]);
    expect(street.get().errors).toEqual([]);
  });

  it("work in a form whose config is a callback, and not without fields", () => {
    const made = withFields(define)(({ city }: { city: string }) => ({ fields: { address: unchecked }, defaultValues: { address: { city } } }));
    expect(mountDefinition(made, { city: "Rome" }).form.field("address").field("city").get().value).toBe("Rome");
    expect(mountDefinition(withFields(define)({ defaultValues: { address: { city: "" } } })).form.field("address")).not.toHaveProperty("field");
  });

  it("show the issues of a submit and of a timing", async () => {
    const submitted = mountDefinition(pipe(define, withFields, withValidation)({ fields: { address } })).form;
    const city = submitted.field("address").field("city");
    city.setValue("");
    expect(await submitted.submit()).toMatchObject({ status: "invalid" });
    expect(city.get().errors).toEqual([{ message: "Required", path: ["address", "city"] }]);
    expect(submitted.field("address").field("street").get().errors).toEqual([]);

    const timed = mountDefinition(pipe(define, withFields, withTimedValidation(fieldTiming({ on: "input" })))({ fields: { address } })).form;
    const group = timed.field("address");
    expect(group.handleBlur).toBeTypeOf("function");
    group.field("street").setErrors({ message: "Mine" });
    group.field("city").setValue("");
    expect(group.field("city").get().errors).toMatchObject([{ message: "Required" }]);
    expect(group.field("street").get().errors).toMatchObject([{ message: "Mine" }]);
    group.field("city").setValue("Oslo");
    expect(group.get().errors).toMatchObject([{ message: "Mine" }]);
  });

  it("show rejected errors, which a later success clears unless somebody wrote them again", async () => {
    let fail = true;
    const definition = withRowErrors(pipe(define, withFields, withRows, withReject))({
      fields: { address: unchecked, people: each({ id: field(""), home: unchecked }) },
      defaultValues: { people: [{ id: "a", home: { street: "", city: "", geo: { lat: 0, lng: 0 }, spot: { x: 0, y: 0 } } }] },
      onSubmit: (_values, { reject }) => {
        if (fail) reject({ "address.city": { message: "No city" }, "address.street": { message: "No street" }, "people.0.home.city": { message: "No home" } });
      },
    });
    const { form } = mountDefinition(definition);
    const group = form.field("address");
    const people = form.rows("people");
    const [row] = people.get().rows;
    if (!row) throw new Error("No row.");
    await form.submit();
    expect(group.field("city").get().errors).toMatchObject([{ message: "No city" }]);
    expect(people.field(row, "home").field("city").get().errors).toMatchObject([{ message: "No home" }]);
    group.field("geo").field("lat").setValue(3);
    expect(group.get().errors).toHaveLength(2);
    group.field("street").setErrors({ message: "Mine" });
    fail = false;
    await form.submit();
    expect(group.get().errors.map(({ message }) => message)).toEqual(["Mine"]);
    expect(people.field(row, "home").field("city").get().errors).toEqual([]);
  });

  it("follow an undo", () => {
    const { form } = mountDefinition(withFeatures(contact, withHistory()));
    const city = form.field("address").field("city");
    city.setValue("Rome");
    form.history.undo();
    expect(city.get()).toMatchObject({ value: "Oslo", dirty: false });
  });
});

describe("fieldsets in rows", () => {
  const people = each({ id: field(""), home: fieldset({ city: field("Oslo"), geo: fieldset({ lat: field(0) }) }) }, { keyOf: ({ id }) => id });
  const defineRows = pipe(define, withFields, withRows);

  function mount() {
    const home = { city: "Oslo", geo: { lat: 0 } };
    const { form } = mountDefinition(defineRows({ fields: { people }, defaultValues: { people: [{ id: "a", home }, { id: "b", home }] } }));
    const rows = form.rows("people");
    const [ada, bo] = rows.get().rows;
    if (!ada || !bo) throw new Error("No rows.");
    return { form, rows, ada, bo };
  }

  it("have handles that follow the row", () => {
    const { form, rows, ada, bo } = mount();
    const city = rows.field(ada, "home").field("city");
    const lat = rows.field(ada, "home").field("geo").field("lat");
    expect(rows.field(ada, "home").field("city")).toBe(city);
    const listener = vi.fn<() => void>();
    city.subscribe(listener);
    lat.setErrors({ message: "Bad lat" });
    rows.move(ada, 1);
    rows.field(bo, "home").field("city").setValue("Rome");
    expect(listener).not.toHaveBeenCalled();
    expect(lat.get().errors).toEqual([{ message: "Bad lat", path: ["people", 1, "home", "geo", "lat"] }]);
    city.setErrors({ message: "Bad city" });
    city.setTouched();
    expect([city.get().touched, rows.field(ada, "home").get().touched, form.field("people").get().touched]).toEqual([true, false, false]);
    city.setValue("Bergen");
    expect(city.get()).toMatchObject({ value: "Bergen", dirty: true, touched: true, errors: [] });
    expect(lat.get().errors).toHaveLength(1);
    expect(form.get().values.people.map(({ home }) => home.city)).toEqual(["Rome", "Bergen"]);
    expect(listener).toHaveBeenCalledTimes(3);
  });

  it("don't wake a touched field's listeners when its row is removed, and do when the row comes back", () => {
    const { form, rows, ada } = mount();
    const { baseline } = form.get();
    const [id, city] = [rows.field(ada, "id"), rows.field(ada, "home").field("city")];
    id.setTouched();
    city.setTouched();
    const [onId, onCity] = [vi.fn<() => void>(), vi.fn<() => void>()];
    id.subscribe(onId);
    city.subscribe(onCity);
    rows.remove(ada);
    expect([onId, onCity].map((listener) => listener.mock.calls.length)).toEqual([0, 0]);
    form.field("people").setValue([...baseline.people]);
    form.reset();
    expect([onId, onCity].map((listener) => listener.mock.calls.length)).toEqual([1, 1]);
    expect(city.get()).toMatchObject({ value: "Oslo", touched: false });
  });

  it("compare a new baseline by its contents", () => {
    const { form, rows, ada } = mount();
    const home = rows.field(ada, "home");
    home.setValue({ city: "Rome", geo: { lat: 0 } });
    const [onHome, onLat] = [vi.fn<() => void>(), vi.fn<() => void>()];
    home.subscribe(onHome);
    home.field("geo").field("lat").subscribe(onLat);
    form.reset({ values: { people: form.get().values.people.map((person) => ({ ...person })) } });
    expect(home.get()).toMatchObject({ dirty: false, value: { city: "Rome" } });
    expect([onHome, onLat].map((listener) => listener.mock.calls.length)).toEqual([1, 0]);
  });

  it("keep their last state once the row is gone", () => {
    const { form, rows, ada, bo } = mount();
    const city = rows.field(ada, "home").field("city");
    const unread = rows.field(bo, "home").field("city");
    city.setValue("Rome");
    const last = city.get();
    rows.remove(ada);
    rows.remove(bo);
    const { values } = form.get();
    city.setValue("Bergen");
    city.setTouched();
    city.setErrors({ message: "Late" });
    expect(city.get()).toBe(last);
    expect(unread.get().value).toBe("Oslo");
    expect(form.get().values).toBe(values);
    expect(form.get().errors).toEqual({});
  });
});

describe("rows.append", () => {
  const defineRows = pipe(define, withFields, withRows, withValidation);

  it("adds a row from the fields' own defaults and what it is given", () => {
    let next = 0;
    const tags = each({ label: field("new") });
    const people = each(
      { id: field("", defaultFactory(() => `id${next++}`)), role: field(validate(required)), home: fieldset({ city: field("Oslo"), zip: field("") }), tags },
      { keyOf: ({ id }) => id },
    );
    const { form } = mountDefinition(defineRows({ fields: { people } }));
    const rows = form.rows("people");
    rows.append({ role: "admin" });
    rows.append({ role: "user", home: { zip: "0150" } });
    expect(form.get().values.people).toEqual([
      { id: "id0", role: "admin", home: { city: "Oslo", zip: "" }, tags: [] },
      { id: "id1", role: "user", home: { city: "Oslo", zip: "0150" }, tags: [] },
    ]);
    expect(form.field("people").get().dirty).toBe(true);
    const [first] = rows.get().rows;
    if (!first) throw new Error("No row.");
    rows.rows(first, "tags").append();
    rows.rows(first, "tags").append({ label: "x" });
    expect(form.get().values.people[0]?.tags).toEqual([{ label: "new" }, { label: "x" }]);
    expect(() => { rows.append({ id: "id0", role: "x" }); }).toThrow("Two rows have the key");
    // @ts-expect-error The role has no default.
    expect(() => { rows.append(); }).toThrow('"role" has no default');
    expect(rows.get().items).toHaveLength(2);
  });
});

describe("a reused fieldset", () => {
  const place = fieldset({ city: field("Oslo", validate(required)), geo: fieldset({ lat: field(1) }) });
  const defineAll = pipe(define, withFields, withRows, withValidation);
  const shared = defineAll({
    fields: {
      billing: place,
      shipping: place,
      office: fieldset({ place }),
      people: each({ id: field(""), home: place, work: place }, { keyOf: ({ id }) => id }),
    },
  });

  it("has its own handles, state and errors in every place", async () => {
    const { form } = mountDefinition(shared);
    const rows = form.rows("people");
    rows.append({ id: "a" });
    const [row] = rows.get().rows;
    if (!row) throw new Error("No row.");
    const places = [form.field("billing"), form.field("shipping"), form.field("office").field("place"), rows.field(row, "home"), rows.field(row, "work")];
    const cities = places.map((handle) => handle.field("city"));
    expect(new Set(cities).size).toBe(5);
    const [billing, shipping] = [form.field("billing"), form.field("shipping")];
    const listener = vi.fn<() => void>();
    shipping.subscribe(listener);
    billing.field("city").setValue("");
    billing.field("geo").field("lat").setValue(2);
    billing.field("city").setTouched();
    expect(listener).not.toHaveBeenCalled();
    expect(cities.map((city) => [city.get().value, city.get().touched])).toEqual([["", true], ...Array.from({ length: 4 }, () => ["Oslo", false])]);
    expect(shipping.get()).toMatchObject({ value: { city: "Oslo", geo: { lat: 1 } }, dirty: false });
    rows.field(row, "work").field("city").setValue("");
    expect(await form.submit()).toMatchObject({ status: "invalid" });
    expect(cities.map((city) => city.get().errors)).toEqual([
      [{ message: "Required", path: ["billing", "city"] }],
      [],
      [],
      [],
      [{ message: "Required", path: ["people", 0, "work", "city"] }],
    ]);
  });

  it("is shared by forms that don't affect each other", () => {
    const [first, second] = [mountDefinition(shared).form, mountDefinition(shared).form];
    const other = mountDefinition(pipe(define, withFields, withValidation)({ fields: { billing: place } })).form;
    first.field("billing").field("geo").field("lat").setValue(5);
    expect([second, other].map((form) => form.field("billing").field("geo").field("lat").get())).toEqual([
      { value: 1, dirty: false, touched: false, errors: [] },
      { value: 1, dirty: false, touched: false, errors: [] },
    ]);
  });
});

it("handles fields named like a handle's members or an object's", () => {
  const named = { field: field("a"), get: field("b"), setValue: field("c"), key: field("d"), row: field("e"), schema: field("f"), constructor: field("g"), "a.b": field("h"), "0": field("i"), ["__proto__"]: field("j") };
  const names = Object.keys(named);
  expect(names).toHaveLength(10);
  const { form } = mountDefinition(withFields(define)({ fields: { field: fieldset({ ...named, get: fieldset(named) }) } }));
  // Only the runtime has a loose name here.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const outer = form.field("field") as unknown as LooseGroup;
  const inner = outer.field("get");
  for (const name of names) {
    inner.field(name).setValue(`new ${name}`);
    expect(inner.field(name).key).toBe(name);
    if (name === "get") continue;
    expect(outer.field(name).get()).toMatchObject({ dirty: false });
  }
  // An integer-like name always comes first in an object, so the order isn't compared.
  expect(new Map(Object.entries(form.get().values.field.get))).toEqual(new Map(names.map((name) => [name, `new ${name}`])));
  inner.field("a.b").setErrors({ message: "Bad" });
  expect(inner.field("a.b").get().errors).toEqual([{ message: "Bad", path: ["field", "get", "a.b"] }]);
  expect(inner.field("constructor").get().errors).toEqual([]);
});

describe("a plain object as a nested group", () => {
  const city = { city: field("") };
  const defineRows = pipe(define, withFields, withRows);

  it("throws on mount and names its path, at any depth", () => {
    const wrap = "is a plain object. Wrap a nested group of fields in fieldset().";
    // @ts-expect-error A group needs fieldset().
    expect(() => mountDefinition(defineRows({ fields: { address: city } }))).toThrow(`"address" ${wrap}`);
    // @ts-expect-error So does one inside a group.
    expect(() => mountDefinition(defineRows({ fields: { address: fieldset({ place: city }) } }))).toThrow(`"address.place" ${wrap}`);
    // @ts-expect-error And one in a row.
    expect(() => mountDefinition(defineRows({ fields: { people: each({ home: city }) } }))).toThrow(`"people.home" ${wrap}`);
    // @ts-expect-error And one in a row of a row in a group.
    expect(() => mountDefinition(defineRows({ fields: { team: fieldset({ people: each({ pets: each({ home: city }) }) }) } }))).toThrow(`"team.people.pets.home" ${wrap}`);
    // @ts-expect-error And one that a callback's config has.
    expect(() => mountDefinition(defineRows(() => ({ fields: { address: city } })))).toThrow(`"address" ${wrap}`);
  });

  it("is fine as the form's fields and as a row", () => {
    const { form } = mountDefinition(defineRows({ fields: { ...city, people: each(city) } }));
    form.rows("people").append({ city: "Oslo" });
    expect(form.get().values).toEqual({ city: "", people: [{ city: "Oslo" }] });
  });
});
