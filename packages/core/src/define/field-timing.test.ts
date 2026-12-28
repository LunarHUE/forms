import { describe, expect, it, vi } from "vitest";
import { each } from "../fields/each.js";
import { field, validate } from "../fields/field.js";
import { fieldset } from "../fields/fieldset.js";
import { schemaField } from "../fields/schema.js";
import { mountDefinition } from "../fixtures/mount.js";
import type { StandardSchemaV1 } from "../standard-schema.js";
import { validateWhen } from "../validation/conditions.js";
import { validateWith } from "../validation/dependencies.js";
import type { FieldsetFailure } from "../validation/fieldset.js";
import type { FieldsetTimingOptions } from "../validation/fieldset-timing.js";
import { validateAsync, type AsyncCheckContext } from "../validation/validate-async.js";
import type { PlatformAbortSignal } from "../value.js";
import { define } from "./define.js";
import { fieldTiming } from "./field-timing.js";
import { pipe } from "./pipe.js";
import { withFields } from "./with-fields.js";
import { withRows } from "./with-rows.js";
import { withTimedValidation, withValidation } from "./with-validation.js";

declare const AbortController: new () => { readonly signal: PlatformAbortSignal; abort(): void };

const error = (message: string) => ({ message });
const at = (message: string, ...path: PropertyKey[]) => ({ message, path });
const matches = (confirm: string, { password }: { password: string }) => (confirm === password ? undefined : error("Differs"));
const undo = () => { throw new Error("undo"); };
/** Lets every settled promise reach the form. */
const settle = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};

/** A schema whose runs the test settles by hand, in any order. An empty value is refused, unless `settle` gets another. */
function deferred() {
  const runs: { readonly value: unknown; settle(answer?: string): void; reject(cause: unknown): void }[] = [];
  const schema: StandardSchemaV1<string, string> = {
    "~standard": {
      version: 1,
      vendor: "test",
      validate: (value) =>
        new Promise((resolve, reject) => {
          runs.push({ value, reject, settle: (answer = value) => { resolve(answer === "" ? { issues: [error("Empty")] } : { value: `${String(answer)}!` }); } });
        }),
    },
  };
  const run = (index: number) => {
    const found = runs[index];
    if (!found) throw new Error(`There is no run ${index}.`);
    return found;
  };
  return { schema, runs, run, values: () => runs.map(({ value }) => value) };
}

function mount(options?: FieldsetTimingOptions) {
  const checked = vi.fn<(value: string) => void>();
  const onSubmit = vi.fn<(values: unknown) => void>();
  const required = (value: string) => {
    checked(value);
    return value ? undefined : error("Required");
  };
  const mounted = mountDefinition(pipe(define, withFields, withTimedValidation(fieldTiming(options)))({
    fields: {
      name: field("", validate(required)),
      password: field(""),
      confirm: field("", validateWith(["password"], matches)),
      address: fieldset({ city: field(""), zip: field("", validateWhen(["city"], (_zip: string, { city }: { city: string }) => city !== ""), validate((zip: string) => (zip ? undefined : error("No zip")))) }),
    },
    onSubmit: (values) => { onSubmit(values); },
  }));
  const commits = vi.fn<() => void>();
  mounted.form.subscribe(commits);
  return { ...mounted, checked, onSubmit, commits };
}

describe("edits and blurs", () => {
  it("clears a refused value's error in the commit of its correction", async () => {
    const { form, checked, commits, onSubmit } = mount();
    const name = form.field("name");
    expect(await form.submit()).toMatchObject({ status: "invalid" });
    expect(name.get().errors).toEqual([at("Required", "name")]);
    commits.mockClear();
    checked.mockClear();
    const seen: unknown[] = [];
    name.subscribe(() => seen.push(name.get()));
    name.setValue("Ada");
    expect(seen).toEqual([{ value: "Ada", dirty: true, touched: false, errors: [] }]);
    expect(commits).toHaveBeenCalledTimes(1);
    expect(checked.mock.calls).toEqual([["Ada"]]);
    expect(await form.submit()).toMatchObject({ status: "succeeded" });
    expect(checked).toHaveBeenCalledTimes(2);
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it("first checks on the handle's blur, which setTouched isn't", () => {
    const { form, checked, commits } = mount();
    const name = form.field("name");
    name.setValue("a");
    name.setValue("");
    name.setTouched();
    expect(checked).not.toHaveBeenCalled();
    commits.mockClear();
    name.handleBlur();
    expect(name.get()).toMatchObject({ touched: true, errors: [at("Required", "name")] });
    expect(commits).toHaveBeenCalledTimes(1);
    name.handleBlur();
    expect(checked).toHaveBeenCalledTimes(1);
    name.setValue((previous) => `${previous}b`);
    expect(name.get()).toMatchObject({ value: "b", errors: [] });
  });

  it("takes when to first check", async () => {
    const input = mount({ on: "input" });
    input.form.field("name").setValue("a");
    input.form.field("name").setValue("");
    expect(input.form.field("name").get().errors).toEqual([at("Required", "name")]);

    const submit = mount({ on: "submit" });
    submit.form.field("name").handleBlur();
    expect(submit.form.field("name").get()).toMatchObject({ touched: true, errors: [] });
    await submit.form.submit();
    expect(submit.form.field("name").get().errors).toEqual([at("Required", "name")]);
  });

  it("checks the fields that read the edited one, in groups too", async () => {
    const { form, commits } = mount();
    await form.submit();
    commits.mockClear();
    form.field("password").setValue("p");
    expect(form.get().issues.confirm).toEqual([at("Differs", "confirm")]);
    form.field("confirm").setValue("p");
    expect(form.get().issues.confirm).toBeUndefined();
    form.field("address").setValue({ city: "Oslo" });
    expect(form.get().issues.address).toEqual([at("No zip", "address", "zip")]);
    form.field("address").setValue({ city: "" });
    expect(form.get().issues.address).toBeUndefined();
    expect(commits).toHaveBeenCalledTimes(4);
  });

  it("returns the same handle every time and keeps forms from one source apart", () => {
    const defineTimed = pipe(define, withFields, withTimedValidation(fieldTiming()));
    const definition = defineTimed({ fields: { name: field("", validate((name: string) => (name ? undefined : error("Required")))) } });
    const [one, two] = [mountDefinition(definition), mountDefinition(definition)];
    expect(one.form.field("name")).toBe(one.form.field("name"));
    one.form.field("name").handleBlur();
    expect(one.form.get().issues).toEqual({ name: [at("Required", "name")] });
    expect(two.form.get()).toMatchObject({ issues: {}, touched: {} });
  });

  it("is opt-in", async () => {
    const { form } = mountDefinition(pipe(define, withFields, withValidation)({ fields: { name: field("", validate(() => error("No"))) } }));
    await form.submit();
    form.field("name").setValue("a");
    expect(form.get().issues).toEqual({ name: [at("No", "name")] });
    expect(form).not.toHaveProperty("validate");
    expect(form.field("name")).not.toHaveProperty("handleBlur");
  });
});

describe("validate", () => {
  it("checks only its scope, returns the output and doesn't submit", async () => {
    const { form, onSubmit } = mount();
    form.field("password").setValue("p");
    expect(form.validate(["name", "address"])).toEqual({ status: "invalid", issues: [{ source: "returned", path: ["name"], error: error("Required") }] });
    expect(form.get().issues).toEqual({ name: [at("Required", "name")] });
    form.field("name").setValue("Ada");
    expect(form.validate(["name", "address"])).toEqual({ status: "valid", output: { name: "Ada", address: { city: "", zip: "" } } });
    expect(form.validate()).toMatchObject({ status: "invalid" });
    expect(form.get().issues).toEqual({ confirm: [at("Differs", "confirm")] });
    await settle();
    expect(onSubmit).not.toHaveBeenCalled();
    expect(form.status.get()).toEqual({ status: "idle" });
  });
});

function mountAsync(options?: FieldsetTimingOptions) {
  const { schema, ...checks } = deferred();
  const onSubmit = vi.fn<(values: unknown) => void>();
  const mounted = mountDefinition(pipe(define, withFields, withTimedValidation(fieldTiming(options)))({ fields: { name: schemaField(schema, ""), other: schemaField(schema, "") }, onSubmit: (values) => { onSubmit(values); } }));
  return { ...mounted, ...checks, onSubmit };
}

/** `name` was refused and then corrected. That check is run 2, and a submit's are 3 and 4. */
async function corrected(options?: FieldsetTimingOptions) {
  const mounted = mountAsync(options);
  const { form, run } = mounted;
  const refused = form.submit();
  run(0).settle();
  run(1).settle();
  await refused;
  form.field("name").setValue("Ada");
  expect(form.get().issues).toHaveProperty("name");
  return { ...mounted, submitted: form.submit(), names: () => form.field("name").get().errors.map(({ message }) => message) };
}

describe("asynchronous checks", () => {
  it("cancels a scoped validate when its field is edited", async () => {
    const { form, run } = mountAsync();
    const result = form.validate(["name"]);
    form.field("name").setValue("Ada");
    run(0).settle();
    expect(await result).toEqual({ status: "cancelled" });
    expect(form.get().issues).toEqual({});
    run(1).settle();
    await settle();
    expect(form.get().issues).toEqual({});
  });

  it("lets a newer check that settled first win over the submit", async () => {
    const { form, run, values, onSubmit } = mountAsync();
    form.field("name").setValue("Ada");
    const submitted = form.submit();
    form.field("name").setValue("");
    expect(values()).toEqual(["Ada", "", ""]);
    run(2).settle();
    await settle();
    expect(form.get().issues).toEqual({ name: [at("Empty", "name")] });
    run(0).settle();
    run(1).settle();
    expect(await submitted).toMatchObject({ status: "invalid" });
    // The submit refused only `other`, and its older look at `name` clears nothing.
    expect(form.get().issues).toEqual({ name: [at("Empty", "name")], other: [at("Empty", "other")] });
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("supersedes a pending edit's check with the submit's", async () => {
    const { form, run, values } = mountAsync();
    form.field("name").handleBlur();
    const submitted = form.submit();
    expect(values()).toEqual(["", "", ""]);
    run(1).settle();
    run(2).settle();
    await submitted;
    const before = form.get();
    run(0).settle();
    await settle();
    expect(form.get()).toBe(before);
  });

  describe("pending when a submit starts that then throws", () => {
    const offline = new Error("offline");

    it("clears the corrected field when the submit settles first", async () => {
      const { form, run, submitted, names } = await corrected();
      run(3).reject(offline);
      run(4).settle();
      expect(await submitted).toMatchObject({ status: "failed", error: offline });
      expect(names()).toEqual(["Empty"]);
      run(2).settle();
      await settle();
      expect(form.get().issues).toEqual({ other: [at("Empty", "other")] });
    });

    it("clears the corrected field when the edit's check settles first", async () => {
      const { form, run, submitted } = await corrected();
      run(2).settle();
      await settle();
      expect(form.get().issues).toEqual({ other: [at("Empty", "other")] });
      run(3).reject(offline);
      run(4).settle();
      expect(await submitted).toMatchObject({ status: "failed", error: offline });
      expect(form.get().issues).toEqual({ other: [at("Empty", "other")] });
    });

    it("goes on through a second submit that throws too", async () => {
      const { form, run, submitted, names } = await corrected();
      run(3).reject(offline);
      run(4).settle();
      await submitted;
      const again = form.submit();
      run(5).reject(offline);
      run(6).settle();
      expect(await again).toMatchObject({ status: "failed" });
      run(2).settle();
      await settle();
      expect(names()).toEqual([]);
    });

    it("is dropped once a later submit has written", async () => {
      const { form, run, submitted } = await corrected();
      run(3).reject(offline);
      run(4).settle();
      await submitted;
      const again = form.submit();
      run(5).settle();
      run(6).settle();
      expect(await again).toMatchObject({ status: "invalid" });
      const before = form.get();
      run(2).reject(offline);
      await settle();
      expect(form.get()).toBe(before);
    });

    it.each(["passes", "throws"])("leaves the last word to a submit that doesn't throw when it %s", async (how) => {
      const { form, run } = mountAsync();
      form.field("name").handleBlur();
      const submitted = form.submit();
      if (how === "passes") run(0).settle("taken since");
      else run(0).reject(offline);
      await settle();
      expect(form.get().issues).toEqual({});
      run(1).settle();
      run(2).settle();
      expect(await submitted).toMatchObject({ status: "invalid" });
      expect(form.get().issues).toEqual({ name: [at("Empty", "name")], other: [at("Empty", "other")] });
    });

    it("reports what it threw itself", async () => {
      const onFailure = vi.fn<(failures: readonly FieldsetFailure[]) => void>();
      const { run, submitted, names } = await corrected({ onFailure });
      run(3).reject(offline);
      run(4).settle();
      await submitted;
      expect(onFailure).not.toHaveBeenCalled();
      run(2).reject(offline);
      await settle();
      expect(onFailure.mock.calls).toEqual([[[{ path: ["name"], cause: offline }]]]);
      expect(names()).toEqual(["Empty"]);
    });

    it.each(["before", "after"])("gives way to an edit made %s the submit throws", async (when) => {
      const { form, run, submitted, names } = await corrected();
      if (when === "before") form.field("name").setValue("");
      run(3).reject(offline);
      run(4).settle();
      await submitted;
      if (when === "after") form.field("name").setValue("");
      run(2).settle();
      await settle();
      expect(names()).toEqual(["Empty"]);
      form.field("name").setValue("Grace");
      run(6).settle();
      await settle();
      expect(names()).toEqual([]);
      run(5).settle();
      await settle();
      expect(names()).toEqual([]);
    });

    it.each(["before", "after"])("comes back when an edit made %s the submit throws is rolled back", async (when) => {
      const { form, run, submitted, names } = await corrected();
      const rollBack = () => {
        expect(() => form.run(() => {
          form.field("name").setValue("");
          undo();
        })).toThrow("undo");
      };
      if (when === "before") rollBack();
      run(3).reject(offline);
      run(4).settle();
      await submitted;
      if (when === "after") rollBack();
      run(5).settle();
      await settle();
      expect(names()).toEqual(["Empty"]);
      run(2).settle();
      await settle();
      expect(names()).toEqual([]);
    });

    it.each(["reset", "dispose"] as const)("is dropped on %s, before and after the submit throws", async (end) => {
      for (const thrown of [false, true]) {
        const { form, dispose, run, submitted } = await corrected();
        if (thrown) {
          run(3).reject(offline);
          run(4).settle();
          await submitted;
        }
        if (end === "reset") {
          form.reset();
          form.field("name").setErrors([error("Taken")]);
        } else dispose();
        const before = form.get();
        for (const index of [2, 3, 4]) run(index).settle();
        await settle();
        expect(form.get()).toBe(before);
      }
    });
  });

  it("brings back the submit's check when an edit rolls back", async () => {
    const { form, run } = mountAsync();
    const submitted = form.submit();
    expect(() => form.run(() => {
      form.field("name").setValue("Ada");
      undo();
    })).toThrow("undo");
    run(2).settle();
    await settle();
    expect(form.get().issues).toEqual({});
    run(0).settle();
    run(1).settle();
    await submitted;
    expect(form.get().issues).toEqual({ name: [at("Empty", "name")], other: [at("Empty", "other")] });
  });

  it("drops everything pending on reset and waits for a first check again", async () => {
    const { form, runs, run } = mountAsync();
    const submitted = form.submit();
    form.field("name").setValue("Ada");
    form.reset();
    expect(await submitted).toMatchObject({ status: "cancelled" });
    for (const pending of runs) pending.settle();
    await settle();
    expect(form.get()).toMatchObject({ values: { name: "" }, issues: {}, dirty: {} });
    form.field("name").setValue("b");
    expect(runs).toHaveLength(3);
    form.field("name").handleBlur();
    expect(run(3).value).toBe("b");
  });

  it("drops everything pending on dispose and stops checking", async () => {
    const onFailure = vi.fn<(failures: readonly FieldsetFailure[]) => void>();
    const { form, dispose, runs, run } = mountAsync({ onFailure });
    const submitted = form.submit();
    form.field("name").setValue("");
    form.field("name").setValue("Ada");
    const validated = form.validate(["other"]);
    const count = runs.length;
    dispose();
    expect(await submitted).toMatchObject({ status: "cancelled" });
    run(0).settle();
    run(2).reject(new Error("offline"));
    run(3).settle();
    expect(await validated).toEqual({ status: "cancelled" });
    await settle();
    expect(form.get().issues).toEqual({});
    expect(onFailure).not.toHaveBeenCalled();
    form.field("name").setValue("Grace");
    form.field("name").handleBlur();
    expect(form.validate()).toEqual({ status: "cancelled" });
    expect(runs).toHaveLength(count);
    expect(form.field("name").get()).toMatchObject({ value: "Grace", touched: true });
  });

  it("starts no first check once disposed, even with on input", () => {
    const { form, dispose, runs } = mountAsync({ on: "input" });
    dispose();
    form.field("name").setValue("Ada");
    expect(runs).toEqual([]);
    expect(form.field("name").get().value).toBe("Ada");
  });

  it("reports what an edit's check threw and settles a submit with it", async () => {
    const onFailure = vi.fn<(failures: readonly FieldsetFailure[]) => void>();
    const { form, run } = mountAsync({ onFailure });
    const offline = new Error("offline");
    form.field("name").handleBlur();
    run(0).reject(offline);
    await settle();
    expect(onFailure.mock.calls).toEqual([[[{ path: ["name"], cause: offline }]]]);
    const submitted = form.submit();
    run(1).reject(offline);
    run(2).settle();
    expect(await submitted).toMatchObject({ status: "failed", error: offline });
    expect(onFailure).toHaveBeenCalledTimes(1);
    expect(form.get().issues).toEqual({});
  });
});

/** Core compiles without the DOM lib, whose signals also have listeners. */
const isTarget = (signal: object): signal is { addEventListener(type: "abort", listener: () => void): void } => "addEventListener" in signal;
const onAbort = (signal: PlatformAbortSignal | undefined, listener: () => void) => {
  if (!signal || !isTarget(signal)) throw new Error("There is no real signal.");
  signal.addEventListener("abort", listener);
};

/** Checks that ask a server, which the test answers by hand. An aborted request rejects, as `fetch` does. */
function mountRequests(options?: FieldsetTimingOptions) {
  interface Request {
    readonly name: string;
    readonly signal: PlatformAbortSignal | undefined;
    readonly answer: (message?: string) => void;
    readonly fail: (cause: unknown) => void;
  }
  const requests: Request[] = [];
  const ask = (name: string) =>
    validateAsync((_value: unknown, { signal }: AsyncCheckContext) =>
      new Promise<{ message: string } | undefined>((resolve, reject) => {
        onAbort(signal, () => { reject(new Error("aborted")); });
        requests.push({ name, signal, fail: reject, answer: (message) => { resolve(message === undefined ? undefined : error(message)); } });
      }));
  const mounted = mountDefinition(pipe(define, withFields, withTimedValidation(fieldTiming(options)))({
    fields: {
      name: field("", ask("name")),
      other: field("", ask("other")),
      plain: field("", validate((value: string) => (value ? undefined : error("Required")))),
      confirm: field("", validateWith(["plain"], (_confirm: string, _values: { plain: string }) => undefined), ask("confirm")),
    },
  }));
  const request = (index: number) => {
    const found = requests[index];
    if (!found) throw new Error(`There is no request ${index}.`);
    return found;
  };
  const aborted = () => requests.map(({ signal }) => signal?.aborted);
  return { ...mounted, requests, request, aborted };
}

describe("abort signals", () => {
  it("abort a field's check when an edit replaces it, and leave the others alone", async () => {
    const onFailure = vi.fn<(failures: readonly FieldsetFailure[]) => void>();
    const { form, request, aborted } = mountRequests({ onFailure });
    form.field("name").handleBlur();
    form.field("other").handleBlur();
    expect(aborted()).toEqual([false, false]);
    form.field("plain").setValue("a");
    form.field("plain").handleBlur();
    form.field("name").setTouched(false);
    form.field("name").setErrors([]);
    expect(aborted()).toEqual([false, false]);
    form.field("name").setValue("Ada");
    expect(aborted()).toEqual([true, false, false]);
    request(1).answer("Taken");
    request(2).answer("Taken too");
    await settle();
    expect(form.get().issues).toEqual({ other: [at("Taken", "other")], name: [at("Taken too", "name")] });
    form.field("name").setValue("Grace");
    // An answered request is over, so nothing aborts it.
    expect(aborted()).toEqual([true, false, false, false]);
    expect(onFailure).not.toHaveBeenCalled();
  });

  it("abort a check that reads the edited field", () => {
    const { form, requests, aborted } = mountRequests();
    form.field("confirm").handleBlur();
    form.field("plain").setValue("a");
    expect(requests.map(({ name }) => name)).toEqual(["confirm", "confirm"]);
    expect(aborted()).toEqual([true, false]);
  });

  it("abort only the edited field of a scope, whose other fields still get their issues", async () => {
    const { form, request, aborted } = mountRequests();
    const result = form.validate(["name", "other"]);
    form.field("name").setValue("Ada");
    expect(aborted()).toEqual([true, false, false]);
    request(1).answer("Taken");
    expect(await result).toEqual({ status: "cancelled" });
    // What the aborted request threw doesn't count.
    expect(form.get().issues).toEqual({ other: [at("Taken", "other")] });
    request(2).answer("Used");
    await settle();
    expect(form.get().issues).toHaveProperty("name");
  });

  it("abort what a newer validate checks again", async () => {
    const { form, request, aborted } = mountRequests();
    const first = form.validate(["name", "other"]);
    const second = form.validate(["other"]);
    expect(aborted()).toEqual([false, true, false]);
    request(0).answer("Taken");
    request(2).answer();
    expect(await first).toEqual({ status: "cancelled" });
    expect(await second).toEqual({ status: "valid", output: { other: "" } });
    expect(form.get().issues).toEqual({ name: [at("Taken", "name")] });
  });

  it("wait for the outermost run, and spare the earlier check when it throws", async () => {
    const { form, request, aborted } = mountRequests();
    form.field("name").handleBlur();
    form.run(() => {
      form.run(() => { form.field("name").setValue("a"); });
      expect(aborted()).toEqual([false, false]);
      form.field("name").setValue("b");
    });
    expect(aborted()).toEqual([true, true, false]);
    expect(() => form.run(() => {
      form.field("name").setValue("c");
      expect(aborted()).toEqual([true, true, false, false]);
      undo();
    })).toThrow("undo");
    expect(aborted()).toEqual([true, true, false, true]);
    request(2).answer("Taken");
    await settle();
    expect(form.get()).toMatchObject({ values: { name: "b" }, issues: { name: [at("Taken", "name")] } });
  });

  it("spare a check that a submit found until the submit has written", async () => {
    const { form, requests, request, aborted } = mountRequests();
    const offline = new Error("offline");
    form.field("name").handleBlur();
    const thrown = form.submit();
    expect(requests).toHaveLength(4);
    form.field("plain").setValue("a");
    form.field("plain").setValue("");
    request(1).fail(offline);
    request(2).answer();
    request(3).answer();
    expect(await thrown).toMatchObject({ status: "failed", error: offline });
    // The dependent `confirm` was asked again for each edit of `plain`.
    expect(requests).toHaveLength(6);
    expect(aborted()).toEqual([false, false, false, false, true, false]);

    const refused = form.submit();
    const last = requests.length;
    for (const { answer } of requests.slice(-3)) answer();
    expect(aborted()[0]).toBe(false);
    expect(await refused).toMatchObject({ status: "invalid" });
    expect(aborted()[0]).toBe(true);
    expect(requests).toHaveLength(last);
  });

  it("leave a submit's own requests to the submission when a field is edited", async () => {
    const { form, aborted } = mountRequests();
    const submitted = form.submit();
    form.field("name").setValue("Ada");
    form.field("name").setValue("Grace");
    expect(aborted()).toEqual([false, false, false, true, false]);
    form.reset();
    expect(aborted()).toEqual([true, true, true, true, true]);
    expect(await submitted).toMatchObject({ status: "cancelled" });
  });

  it("abort on reset, of a pristine form too, but not a check that started after it", async () => {
    const { form, request, aborted } = mountRequests();
    const result = form.validate(["name"]);
    form.reset();
    expect(aborted()).toEqual([true]);
    expect(await result).toEqual({ status: "cancelled" });
    form.field("name").handleBlur();
    expect(aborted()).toEqual([true, false]);
    request(1).answer("Taken");
    await settle();
    expect(form.get().issues).toEqual({ name: [at("Taken", "name")] });
  });

  it("abort on dispose, for good even if a run around it throws", async () => {
    const onFailure = vi.fn<(failures: readonly FieldsetFailure[]) => void>();
    const { form, dispose, aborted } = mountRequests({ onFailure });
    form.field("name").handleBlur();
    const result = form.validate(["other"]);
    expect(() => form.run(() => {
      form.field("name").setValue("Ada");
      dispose();
      expect(aborted()).toEqual([true, true, true]);
      undo();
    })).toThrow("undo");
    expect(await result).toEqual({ status: "cancelled" });
    await settle();
    expect(form.get().issues).toEqual({});
    expect(onFailure).not.toHaveBeenCalled();
  });

  it("let an abort listener write to the form", async () => {
    const { form, request, aborted } = mountRequests();
    form.field("name").handleBlur();
    onAbort(request(0).signal, () => { form.field("name").setValue("from listener"); });
    form.field("name").setValue("Ada");
    expect(form.get().values.name).toBe("from listener");
    expect(aborted()).toEqual([true, true, false]);
    request(2).answer("Taken");
    await settle();
    expect(form.get().issues).toEqual({ name: [at("Taken", "name")] });
  });

  it("make no controller for synchronous checks and cached answers", () => {
    const abort = vi.fn<() => void>();
    const made = vi.fn<() => void>();
    const Native = AbortController;
    vi.stubGlobal("AbortController", class extends Native {
      constructor() {
        super();
        made();
      }
    });
    try {
      const { form } = mountDefinition(pipe(define, withFields, withTimedValidation(fieldTiming()))({
        fields: {
          plain: field("", validate((value: string) => (value ? undefined : error("Required")))),
          cached: field("", validateAsync((value: string, { signal }: AsyncCheckContext) => {
            onAbort(signal, abort);
            return value ? undefined : error("Required");
          })),
        },
      }));
      form.field("plain").handleBlur();
      form.field("plain").setValue("a");
      expect(made).not.toHaveBeenCalled();
      form.field("cached").handleBlur();
      expect(form.get().issues).toEqual({ cached: [at("Required", "cached")] });
      form.field("cached").setValue("a");
      expect(form.get().issues).toEqual({});
      expect(abort).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

interface Member {
  id: number;
  email: string;
}

function mountRows(members: Member[], email: StandardSchemaV1<string, string>) {
  const row = { id: field(0), email: schemaField(email, "") };
  const mounted = mountDefinition(pipe(define, withFields, withRows, withTimedValidation(fieldTiming()))({ fields: { members: each(row, { keyOf: ({ id }) => id }) }, defaultValues: { members } }));
  const { form } = mounted;
  const rows = form.rows("members");
  const row0 = () => {
    const [first] = rows.get().rows;
    if (!first) throw new Error("There are no rows.");
    return first;
  };
  return { ...mounted, rows, row0, paths: () => form.field("members").get().errors.map(({ path }) => path?.join(".")) };
}

describe("rows", () => {
  const validated = vi.fn<(value: unknown) => void>();
  const email: StandardSchemaV1<string, string> = {
    "~standard": {
      version: 1,
      vendor: "test",
      validate: (value) => {
        validated(value);
        return value === "" ? { issues: [error("Empty")] } : { value: String(value) };
      },
    },
  };
  const [bad, good, worse] = [{ id: 1, email: "" }, { id: 2, email: "b" }, { id: 3, email: "" }];

  it("checks what row operations write, once and in their commit", async () => {
    const { form, rows, row0, paths } = mountRows([bad, good], email);
    rows.move(row0(), 1);
    rows.move(row0(), 1);
    expect(paths()).toEqual([]);
    await form.submit();
    expect(paths()).toEqual(["members.0.email"]);
    const commits = vi.fn<() => void>();
    form.subscribe(commits);
    validated.mockClear();
    rows.move(row0(), 1);
    expect(paths()).toEqual(["members.1.email"]);
    expect(validated).toHaveBeenCalledTimes(2);
    rows.insert(0, worse);
    expect(paths()).toEqual(["members.2.email"]);
    rows.set(row0(), { ...worse, email: "c" });
    expect(paths()).toEqual(["members.2.email"]);
    rows.set(row0(), worse);
    expect(paths()).toEqual(["members.2.email"]);
    rows.field(row0(), "email").handleBlur();
    expect(paths()).toEqual(["members.0.email", "members.2.email"]);
    expect(commits).toHaveBeenCalledTimes(5);
    expect(rows.get().items).toBe(form.get().values.members);
  });

  it("refuses duplicate keys before it checks anything", async () => {
    const { form, rows, paths } = mountRows([bad, good], email);
    await form.submit();
    const before = form.get();
    validated.mockClear();
    expect(() => { rows.insert(0, good); }).toThrow(/Two rows have the key 2\b/);
    expect(() => { form.field("members").setValue([bad, bad]); }).toThrow(/Two rows have the key 1\b/);
    expect(validated).not.toHaveBeenCalled();
    expect(form.get()).toBe(before);
    expect(paths()).toEqual(["members.0.email"]);
  });

  it("puts rows, issues and first checks back when a run throws", async () => {
    const { form, rows, row0, paths } = mountRows([bad, good], email);
    await form.submit();
    expect(() => form.run(() => {
      rows.move(row0(), 1);
      expect(paths()).toEqual(["members.1.email"]);
      undo();
    })).toThrow("undo");
    expect(paths()).toEqual(["members.0.email"]);
    rows.remove(row0());
    expect(paths()).toEqual([]);
  });

  it("keeps the submit's other issues, moved with their rows, until the newer check settles", async () => {
    const { schema, run, runs } = deferred();
    const { form, rows, row0, paths } = mountRows([bad, good, worse], schema);
    const submitted = form.submit();
    rows.move(row0(), 2);
    rows.set(row0(), { ...good, email: "" });
    expect(runs).toHaveLength(9);
    for (let index = 0; index < 3; index++) run(index).settle();
    expect(await submitted).toMatchObject({ status: "invalid" });
    // `bad` is at 2 and `worse` at 1. Only the newest check knows of the edited row.
    expect(paths()).toEqual(["members.2.email", "members.1.email"]);
    for (let index = 3; index < 6; index++) run(index).settle();
    await settle();
    expect(paths()).toEqual(["members.2.email", "members.1.email"]);
    for (let index = 6; index < 9; index++) run(index).settle();
    await settle();
    expect(paths()).toEqual(["members.0.email", "members.1.email", "members.2.email"]);
  });

  it("aborts the requests of all rows when one of them is written", () => {
    const signals: AsyncCheckContext["signal"][] = [];
    const row = {
      id: field(0),
      email: field("", validateAsync((_email: string, { signal }: AsyncCheckContext) => {
        signals.push(signal);
        return new Promise<undefined>(() => undefined);
      })),
    };
    const { form } = mountDefinition(pipe(define, withFields, withRows, withTimedValidation(fieldTiming()))({ fields: { members: each(row, { keyOf: ({ id }) => id }) }, defaultValues: { members: [bad, good] } }));
    form.field("members").handleBlur();
    const [first] = form.rows("members").get().rows;
    if (!first) throw new Error("There are no rows.");
    form.rows("members").move(first, 1);
    expect(signals.map((signal) => signal?.aborted)).toEqual([true, true, false, false]);
  });

  it("drops the checks on dispose, and the form keeps its rows", async () => {
    const { schema, runs } = deferred();
    const { form, rows, dispose, paths } = mountRows([bad], schema);
    form.field("members").handleBlur();
    const { items } = rows.get();
    dispose();
    for (const pending of runs) pending.settle();
    await settle();
    expect(paths()).toEqual([]);
    expect(rows.get().items).toBe(items);
    expect(form.get().values.members).toBe(items);
  });
});
