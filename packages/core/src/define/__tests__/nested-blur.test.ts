import { describe, expect, it, vi } from "vitest";
import { each } from "../../fields/each.js";
import { field, validate } from "../../fields/field.js";
import { fieldset } from "../../fields/fieldset.js";
import { mountDefinition } from "../../fixtures/mount.js";
import type { StandardSchemaV1 } from "../../standard-schema.js";
import { validateWhen } from "../../validation/conditions.js";
import { debounce } from "../../validation/debounce.js";
import { validateWith } from "../../validation/dependencies.js";
import type { FieldsetFailure } from "../../validation/fieldset.js";
import type { FieldsetTimingOptions } from "../../validation/fieldset-timing.js";
import { validateAsync } from "../../validation/validate-async.js";
import { validateRows } from "../../validation/validate-rows.js";
import type { PlatformAbortSignal } from "../../value.js";
import { define } from "../define.js";
import { fieldTiming } from "../field-timing.js";
import { pipe } from "../pipe.js";
import { withFields } from "../with-fields.js";
import { withRows } from "../with-rows.js";
import { withSchema } from "../with-schema.js";
import { withTimedValidation, withValidation } from "../with-validation.js";
import { merge } from "../merge.js";

const error = (message: string) => ({ message });
const at = (message: string, ...path: PropertyKey[]) => ({ message, path });
const required = (value: string) => (value ? undefined : error("Required"));
const offline = new Error("offline");
/** Lets every settled promise reach the form. */
const settle = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};

const timed = (options?: FieldsetTimingOptions) => pipe(define, withFields, withRows, withTimedValidation(fieldTiming(options)));

/** An asynchronous check that the test answers by hand, by the value it was asked about. */
function server() {
  const asked: { readonly value: string; readonly signal: PlatformAbortSignal | undefined; readonly answer: (message?: string) => void }[] = [];
  const check = validateAsync((value: string, { signal }) =>
    new Promise<{ message: string } | undefined>((resolve) => {
      asked.push({ value, signal, answer: (message) => { resolve(message === undefined ? undefined : error(message)); } });
    }));
  return { check, asked };
}

const street = field("", validate(required));
const city = field("", validate(required));
const geo = fieldset({ lat: field("", validate(required)), lng: field("", validate(required)) });

const mountAddress = (options?: FieldsetTimingOptions) => {
  const { form } = mountDefinition(timed(options)({ fields: { address: fieldset({ street, city, geo }), name: field("", validate(required)) } }));
  return { form, group: form.field("address") };
};

describe("a blur in a fieldset", () => {
  it("distinguishes a single key containing a separator from a nested path", () => {
    const address = fieldset({ "home\0city": city, home: fieldset({ city }) });
    const { form } = mountDefinition(timed()({ fields: { address } }));
    const group = form.field("address");
    group.field("home").field("city").handleBlur();
    expect(group.field("home").field("city").get().errors).toHaveLength(1);
    expect(group.field("home\0city").get().errors).toHaveLength(0);
  });

  it("touches and checks only that field, in one commit", () => {
    const { form, group } = mountAddress();
    const commits = vi.fn<() => void>();
    form.subscribe(commits);
    group.field("city").handleBlur();
    expect(commits).toHaveBeenCalledTimes(1);
    expect(form.get().issues).toEqual({ address: [at("Required", "address", "city")] });
    expect(group.field("city").get()).toMatchObject({ touched: true, errors: [at("Required", "address", "city")] });
    expect(group.field("street").get()).toMatchObject({ touched: false, errors: [] });
    expect(group.field("geo").get()).toMatchObject({ touched: false, errors: [] });
    expect(group.get().touched).toBe(false);
    group.field("city").handleBlur();
    expect(commits).toHaveBeenCalledTimes(1);
  });

  it("checks the blurred fields on later edits, and still not the others", () => {
    const { form, group } = mountAddress();
    group.field("city").handleBlur();
    group.field("street").setValue("Main");
    group.field("street").setValue("");
    expect(form.get().issues).toEqual({ address: [at("Required", "address", "city")] });
    group.field("city").setValue("Oslo");
    expect(form.get().issues).toEqual({});
    group.field("geo").field("lat").handleBlur();
    expect(form.get().issues).toEqual({ address: [at("Required", "address", "geo", "lat")] });
    group.field("city").setValue("");
    expect(form.get().issues.address).toEqual([at("Required", "address", "city"), at("Required", "address", "geo", "lat")]);
  });

  it("covers all of a nested group when the group is blurred, before or after a field in it", () => {
    for (const first of [true, false]) {
      const { form, group } = mountAddress();
      if (first) group.field("geo").field("lat").handleBlur();
      group.field("geo").handleBlur();
      group.field("geo").field("lng").handleBlur();
      expect(form.get().issues.address).toEqual([at("Required", "address", "geo", "lat"), at("Required", "address", "geo", "lng")]);
    }
  });

  it("gives way to a blur of the whole field, a validate and a submit", async () => {
    const all = [at("Required", "address", "street"), at("Required", "address", "city"), at("Required", "address", "geo", "lat"), at("Required", "address", "geo", "lng")];
    const whole = [
      async ({ group }: ReturnType<typeof mountAddress>) => { group.handleBlur(); },
      async ({ form }: ReturnType<typeof mountAddress>) => { await form.validate(["address"]); },
      async ({ form }: ReturnType<typeof mountAddress>) => { expect(await form.submit()).toMatchObject({ status: "invalid" }); },
    ];
    for (const check of whole) {
      const mounted = mountAddress();
      mounted.group.field("city").handleBlur();
      await check(mounted);
      expect(mounted.form.get().issues.address).toEqual(all);
      mounted.group.field("city").setValue("Oslo");
      expect(mounted.form.get().issues.address).toEqual(all.filter(({ path }) => path[1] !== "city"));
    }
  });

  it("is forgotten by a reset and by a run that throws", () => {
    const { form, group } = mountAddress();
    expect(() => {
      form.run(() => {
        group.field("city").handleBlur();
        throw offline;
      });
    }).toThrow(offline);
    expect(group.field("city").get()).toMatchObject({ touched: false, errors: [] });
    group.field("city").setValue("x");
    group.field("city").setValue("");
    expect(form.get().issues).toEqual({});
    group.field("city").handleBlur();
    form.reset();
    group.field("city").setValue("x");
    group.field("city").setValue("");
    expect(form.get().issues).toEqual({});
  });

  it("only touches with on: input, and setTouched never checks", () => {
    const input = mountAddress({ on: "input" });
    input.group.field("city").handleBlur();
    expect(input.group.field("city").get()).toMatchObject({ touched: true, errors: [] });
    const { group } = mountAddress();
    group.field("city").setTouched();
    expect(group.field("city").get()).toMatchObject({ touched: true, errors: [] });
  });

  it("isn't there without a timing", () => {
    const { form } = mountDefinition(pipe(define, withFields, withValidation)({ fields: { address: fieldset({ city }) } }));
    expect(form.field("address").field("city")).not.toHaveProperty("handleBlur");
  });

  it("only touches once the form is unmounted", () => {
    const { form, dispose } = mountDefinition(timed()({ fields: { address: fieldset({ city }) } }));
    dispose();
    form.field("address").field("city").handleBlur();
    expect(form.field("address").field("city").get()).toMatchObject({ touched: true, errors: [] });
  });

  it("reads the fields beside it, and checks again when they change", () => {
    const max = field(1, validateWith(["min"], (value: number, { min }: { min: number }) => (value < min ? error("Below min") : undefined)));
    const { form } = mountDefinition(timed()({ fields: { range: fieldset({ min: field(5), max }) } }));
    form.field("range").field("max").handleBlur();
    expect(form.field("range").field("max").get().errors).toEqual([at("Below min", "range", "max")]);
    form.field("range").field("min").setValue(0);
    expect(form.field("range").field("max").get().errors).toEqual([]);
  });

  it("doesn't report a condition that throws for a field nobody blurred", () => {
    const onFailure = vi.fn<(failures: readonly FieldsetFailure[]) => void>();
    const broken = field("", validateWhen(["city"], (_value: string, _group: { city: string }) => { throw offline; }), validate(required));
    const { form } = mountDefinition(timed({ onFailure })({ fields: { group: fieldset({ city, broken }) } }));
    form.field("group").field("city").handleBlur();
    expect(form.get().issues).toEqual({ group: [at("Required", "group", "city")] });
    expect(onFailure).not.toHaveBeenCalled();
    form.field("group").field("broken").handleBlur();
    expect(onFailure.mock.calls).toEqual([[[{ path: ["group", "broken"], cause: offline }]]]);
  });
});

const mountAccount = () => {
  const user = server();
  const code = server();
  const { form } = mountDefinition(timed()({ fields: { account: fieldset({ user: field("ada", user.check), code: field("x1", code.check), note: field("", validate(required)) }) } }));
  return { form, user, code, group: form.field("account") };
};

describe("a blur in a fieldset with asynchronous checks", () => {
  it("doesn't start those of the other fields", async () => {
    const { form, user, code, group } = mountAccount();
    group.field("note").handleBlur();
    expect([user.asked, code.asked]).toEqual([[], []]);
    expect(group.pending.get()).toBe(false);
    group.field("user").handleBlur();
    expect(group.pending.get()).toBe(true);
    expect(code.asked).toEqual([]);
    user.asked[0]?.answer("Taken");
    await settle();
    expect(group.pending.get()).toBe(false);
    expect(form.get().issues.account).toEqual([at("Taken", "account", "user"), at("Required", "account", "note")]);
  });

  it("aborts what an edit made stale and drops its late answer", async () => {
    const { user, group } = mountAccount();
    group.field("user").handleBlur();
    group.field("user").setValue("bob");
    expect(user.asked.map(({ value, signal }) => [value, signal?.aborted])).toEqual([["ada", true], ["bob", false]]);
    user.asked[1]?.answer();
    user.asked[0]?.answer("Taken");
    await settle();
    expect(group.field("user").get().errors).toEqual([]);
  });

  it("asks again for a field whose check another blur replaced", async () => {
    const { user, code, group } = mountAccount();
    group.field("user").handleBlur();
    group.field("code").handleBlur();
    expect(user.asked.map(({ signal }) => signal?.aborted)).toEqual([true, false]);
    user.asked[1]?.answer("Taken");
    code.asked[0]?.answer("Wrong");
    await settle();
    expect(group.get().errors).toEqual([at("Taken", "account", "user"), at("Wrong", "account", "code")]);
  });

  it("lets a submit check everything and decide the errors", async () => {
    const { form, user, code, group } = mountAccount();
    group.field("user").handleBlur();
    const submitted = form.submit();
    user.asked[1]?.answer("Taken");
    code.asked[0]?.answer("Wrong");
    expect(await submitted).toMatchObject({ status: "invalid" });
    expect(user.asked[0]?.signal?.aborted).toBe(true);
    user.asked[0]?.answer();
    await settle();
    expect(group.get().errors).toEqual([at("Taken", "account", "user"), at("Wrong", "account", "code"), at("Required", "account", "note")]);
  });

  it("ends the delay that an edit of the field started", async () => {
    vi.useFakeTimers();
    try {
      const ask = vi.fn<(value: string) => Promise<undefined>>(async () => undefined);
      const { form } = mountDefinition(timed()({ fields: { account: fieldset({ user: field("", debounce(500, validateAsync(ask))) }) } }));
      const user = form.field("account").field("user");
      user.handleBlur();
      ask.mockClear();
      user.setValue("ada");
      expect(ask).not.toHaveBeenCalled();
      user.handleBlur();
      await settle();
      expect(ask).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});

interface Person { id: string; email: string; home: { city: string }; tags: { id: string; label: string }[] }
const person = (id: string, email = ""): Person => ({ id, email, home: { city: "" }, tags: [{ id: "t", label: "" }] });
const keyOf = ({ id }: { id: string }) => id;

const mount = (people: Person[], email = field("", validate(required))) => {
  const { form } = mountDefinition(timed()({
    fields: { people: each({ id: field(""), email, home: fieldset({ city }), tags: each({ id: field(""), label: field("", validate(required)) }, { keyOf }) }, { keyOf }) },
    defaultValues: { people },
  }));
  const rows = form.rows("people");
  const rowAt = (index: number) => {
    const row = rows.get().rows[index];
    if (!row) throw new Error(`There is no row ${index}.`);
    return row;
  };
  return { form, rows, rowAt };
};

describe("a blur in a row", () => {
  it("checks only that field, also in a fieldset or a row of the row", () => {
    const { form, rows, rowAt } = mount([person("a"), person("b")]);
    const b = rowAt(1);
    rows.field(b, "email").handleBlur();
    expect(form.get().issues).toEqual({ people: [at("Required", "people", 1, "email")] });
    expect(form.field("people").get().touched).toBe(false);
    expect(rows.field(rowAt(0), "email").get()).toMatchObject({ touched: false, errors: [] });
    rows.field(b, "home").field("city").handleBlur();
    const tags = rows.rows(b, "tags");
    const [tag] = tags.get().rows;
    if (!tag) throw new Error("There is no tag.");
    tags.field(tag, "label").handleBlur();
    expect(form.get().issues.people).toEqual([
      at("Required", "people", 1, "email"),
      at("Required", "people", 1, "home", "city"),
      at("Required", "people", 1, "tags", 0, "label"),
    ]);
  });

  it("follows the row when it moves, and goes away with it", () => {
    const { form, rows, rowAt } = mount([person("a"), person("b")]);
    const b = rowAt(1);
    rows.field(b, "email").handleBlur();
    rows.move(b, 0);
    expect(form.get().issues).toEqual({ people: [at("Required", "people", 0, "email")] });
    rows.insert(0, person("c"));
    expect(form.get().issues).toEqual({ people: [at("Required", "people", 1, "email")] });
    rows.field(b, "email").setValue("b@x");
    expect(form.get().issues).toEqual({});
    rows.field(b, "email").setValue("");
    expect(rows.field(b, "email").get().errors).toEqual([at("Required", "people", 1, "email")]);
    rows.remove(b);
    expect(form.get().issues).toEqual({});
    // The rest of the array still waits for its first check.
    rows.insert(0, person("d"));
    expect(form.get().issues).toEqual({});
    const before = form.get();
    rows.field(b, "email").handleBlur();
    expect(form.get()).toBe(before);
    rows.field(rowAt(0), "email").handleBlur();
    expect(form.get().issues).toEqual({ people: [at("Required", "people", 0, "email")] });
  });

  it("asks again and drops the old answer when its row moves during a check", async () => {
    const { check, asked } = server();
    const { form, rows, rowAt } = mount([person("a", "a@x"), person("b", "b@x")], field("", check));
    const b = rowAt(1);
    rows.field(b, "email").handleBlur();
    rows.move(b, 0);
    expect(asked.map(({ value, signal }) => [value, signal?.aborted])).toEqual([["b@x", true], ["b@x", false]]);
    asked[0]?.answer("Old");
    asked[1]?.answer("Taken");
    await settle();
    expect(form.get().issues).toEqual({ people: [at("Taken", "people", 0, "email")] });
    expect(rows.field(b, "email").get().errors).toMatchObject([{ message: "Taken" }]);
  });

  it("shows what a check of the whole array puts on that field, and nothing it puts elsewhere", () => {
    const unique = validateRows((items: readonly { email: string }[]) =>
      items.flatMap(({ email }, index) => (items.filter((other) => other.email === email).length > 1 ? [{ message: "Twice", path: [index, "email"] as const }] : [])));
    const { form } = mountDefinition(timed()({
      fields: { people: field(each({ id: field(""), email: field("") }, { keyOf }), unique) },
      defaultValues: { people: [{ id: "a", email: "x" }, { id: "b", email: "x" }] },
    }));
    const rows = form.rows("people");
    const [, b] = rows.get().rows;
    if (!b) throw new Error("There is no row.");
    rows.field(b, "email").handleBlur();
    expect(form.get().issues).toEqual({ people: [at("Twice", "people", 1, "email")] });
  });
});

describe("a blur in a fieldset under a schema for the whole form", () => {
  it("shows the schema's issues on that field alone, and checks a second one after an unrelated edit", async () => {
    interface Values { name: string; account: { user: string; code: string } }
    const schema: StandardSchemaV1<Values, Values> = {
      "~standard": {
        version: 1,
        vendor: "test",
        validate: (value) => {
          // oxlint-disable-next-line typescript/no-unsafe-type-assertion
          const values = value as Values;
          const issues = (["user", "code"] as const).flatMap((key) => (values.account[key] ? [] : [{ message: `No ${key}`, path: ["account", key] }]));
          return issues.length > 0 ? { issues } : { value: values };
        },
      },
    };
    const { check, asked } = server();
    const { form } = mountDefinition(withSchema()(timed())({
      fields: merge(schema, { account: fieldset({ user: field(""), code: field("", check) }) }),
      defaultValues: { name: "" },
    }));
    const account = form.field("account");
    account.field("user").handleBlur();
    expect(form.get().issues).toEqual({ account: [at("No user", "account", "user")] });
    account.setValue({ user: "ada", code: "1" });
    expect(form.get().issues).toEqual({});
    expect(asked).toEqual([]);
    account.field("code").handleBlur();
    // The group is the same, but what the schema's edit check knows about it is from before the blur.
    form.field("name").setValue("Ada");
    expect(asked.map(({ signal }) => signal?.aborted)).toEqual([true, false]);
    asked[1]?.answer("Wrong");
    await settle();
    expect(form.get().issues).toEqual({ account: [at("Wrong", "account", "code")] });
  });
});
