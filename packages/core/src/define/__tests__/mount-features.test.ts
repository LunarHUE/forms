import { describe, expect, it, vi } from "vitest";
import { feature, type FeatureContext } from "../../features/feature.js";
import { addFeature } from "../../features/plan.js";
import { each } from "../../fields/each.js";
import { field, validate } from "../../fields/field.js";
import { mountDefinition, withPlan } from "../../fixtures/mount.js";
import { validateAsync, type AsyncCheckContext } from "../../validation/validate-async.js";
import { define } from "../define.js";
import { fieldTiming } from "../field-timing.js";
import { pipe } from "../pipe.js";
import { withFields } from "../with-fields.js";
import { withRows } from "../with-rows.js";
import { withTimedValidation, withValidation } from "../with-validation.js";


/** What `changes` needs of a form. Any form from the mount functions fits. */
interface Source {
  readonly subscribe: (listener: () => void) => () => void;
}
interface Counted {
  readonly count: () => number;
}

/** Counts the form's commits until the form is disposed. */
const changes = feature({
  name: "changes",
  setup: ({ onCleanup }, form: Source) => {
    let commits = 0;
    onCleanup(form.subscribe(() => { commits++; }));
    return { count: () => commits };
  },
});
const report = feature({
  name: "report",
  requires: ["changes"],
  setup: ({ form }: FeatureContext<{ changes: Counted }>, unit: string) => ({ text: () => `${form.changes.count()} ${unit}` }),
});
/** Records its setup and cleanup in `log`. */
const logged = <const Name extends string>(name: Name, log: string[]) => ({
  name,
  requires: [],
  setup: (_form: object, onCleanup: (cleanup: () => void) => void) => {
    log.push(`${name} set up`);
    onCleanup(() => { log.push(`${name} cleaned up`); });
    return {};
  },
});
const broken = (error: unknown) => ({ name: "broken", requires: [], setup: () => { throw error; } });

const contact = define(({ name }: { name: string }) => ({ defaultValues: { name }, onSubmit: (values) => values.name }));

const mountCounted = (name: string) =>
  mountDefinition(withPlan(contact, (plan, form) => pipe(plan, changes(form))), { name });

describe("a form with features", () => {
  it("installs each feature once, on the form the features were given", () => {
    const setup = vi.fn<(context: object, form: object) => object>(() => ({}));
    const probe = feature({ name: "probe", setup });
    let plans = 0;
    const { form } = mountDefinition(withPlan(contact, (plan, given) => {
      plans++;
      return pipe(plan, changes(given), report("edits"), probe(given));
    }), { name: "Ada" });
    expect(plans).toBe(1);
    expect(setup).toHaveBeenCalledTimes(1);
    expect(setup.mock.calls[0]?.[1]).toBe(form);
    form.field("name").setValue("Grace");
    expect(form.changes.count()).toBe(1);
    expect(form.report.text()).toBe("1 edits");
  });

  it("gives features the same handles as the caller", async () => {
    const shout = feature({
      name: "shout",
      setup: (_context, name: { get(): { readonly value: string }; setValue(value: string): void }) => ({
        name,
        run: () => { name.setValue(name.get().value.toUpperCase()); },
      }),
    });
    const { form } = mountDefinition(withPlan(contact, (plan, given) => pipe(plan, shout(given.field("name")))), { name: "Ada" });
    expect(form.shout.name).toBe(form.field("name"));
    form.shout.run();
    expect(form.field("name").get()).toMatchObject({ value: "ADA", dirty: true });
    expect(await form.submit()).toMatchObject({ status: "succeeded", result: "ADA" });
  });

  it("takes a substitute under the same name", () => {
    const fixed = feature({ name: "changes", setup: () => ({ count: () => 7 }) });
    const { form } = mountDefinition(withPlan(contact, (plan) => pipe(plan, fixed(), report("edits"))), { name: "Ada" });
    form.field("name").setValue("Grace");
    expect(form.report.text()).toBe("7 edits");
  });

  it("keeps two instances apart", () => {
    const first = mountCounted("Ada");
    const second = mountCounted("Lin");
    first.form.field("name").setValue("Grace");
    expect([first.form.changes.count(), second.form.changes.count()]).toEqual([1, 0]);
    first.dispose();
    second.form.field("name").setValue("Barbara");
    first.form.field("name").setValue("Edith");
    expect([first.form.changes.count(), second.form.changes.count()]).toEqual([1, 1]);
  });

  it("cancels the submission, then cleans up in reverse, once", async () => {
    const log: string[] = [];
    const slow = define({ defaultValues: { name: "" }, onSubmit: () => new Promise<void>(() => {}) });
    const { form, dispose } = mountDefinition(withPlan(slow, (plan) => addFeature(addFeature(plan, logged("a", log)), logged("b", log))));
    form.status.subscribe(() => { log.push(form.status.get().status); });
    const pending = form.submit();
    dispose();
    dispose();
    expect(log).toEqual(["a set up", "b set up", "submitting", "idle", "b cleaned up", "a cleaned up"]);
    expect(await pending).toMatchObject({ status: "cancelled" });
    expect(await form.submit()).toMatchObject({ status: "cancelled" });
  });

  it("cleans up after a setup that throws, and throws its error", async () => {
    const log: string[] = [];
    const failure = new Error("no storage");
    let started: Promise<unknown> | undefined;
    const saves = feature({ name: "saves", setup: (_context, submit: () => Promise<unknown>) => { started = submit(); } });
    const slow = define({ defaultValues: { name: "" }, onSubmit: () => new Promise<void>(() => {}) });
    expect(() => mountDefinition(withPlan(slow, (plan, form) =>
      addFeature(addFeature(addFeature(pipe(plan, saves(() => form.submit())), logged("a", log)), broken(failure)), logged("later", log))))).toThrow(failure);
    expect(log).toEqual(["a set up", "a cleaned up"]);
    expect(await started).toMatchObject({ status: "cancelled" });
  });

  it.each(["field", "get", "subscribe", "run", "status", "submit", "reset"])("refuses the form's own name %s before any setup", (name) => {
    const log: string[] = [];
    expect(() => mountDefinition(withPlan(contact, (plan) => addFeature(addFeature(plan, logged("a", log)), logged(name, log))), { name: "Ada" })).toThrow(`Feature name "${name}" is reserved.`);
    expect(log).toEqual([]);
  });
});

describe("a form with fields and features", () => {
  const required = validate((value: string) => (value ? undefined : { message: "Required" }));

  /** A form with rows, and with a timed check that never settles. `signals` has each check's signal. */
  function team() {
    const log: string[] = [];
    const signals: AsyncCheckContext["signal"][] = [];
    const taken = validateAsync((_value: string, { signal }: AsyncCheckContext) => {
      signals.push(signal);
      return new Promise<undefined>(() => {});
    });
    const definition = pipe(define, withFields, withRows, withTimedValidation(fieldTiming({ on: "input" })))({
      fields: { name: field("Ada", required, taken), members: each({ id: field(0) }, { keyOf: ({ id }) => id }) },
      defaultValues: { members: [{ id: 1 }, { id: 2 }] },
      onSubmit: (values) => values.name,
    });
    return { log, signals, definition };
  }

  it("installs them once, on the form with rows and timed handles", () => {
    const { definition, signals } = team();
    const setup = vi.fn<(context: object, form: object) => object>(() => ({}));
    const probe = feature({ name: "probe", setup });
    const parts = feature({ name: "parts", setup: (_context, name: object, members: object) => ({ name, members }) });
    const { form, dispose } = mountDefinition(withPlan(definition, (plan, given) =>
      pipe(plan, changes(given), report("edits"), parts(given.field("name"), given.rows("members")), probe(given))));
    expect(setup).toHaveBeenCalledTimes(1);
    expect(setup.mock.calls[0]?.[1]).toBe(form);
    expect(form.parts.name).toBe(form.field("name"));
    expect(form.parts.members).toBe(form.rows("members"));
    form.field("name").setValue("Grace");
    expect(form.field("name").pending.get()).toBe(true);
    expect(signals).toHaveLength(1);
    expect(form.report.text()).toBe("1 edits");
    dispose();
  });

  it("works without rows and timing", async () => {
    const definition = pipe(define, withFields, withValidation)({ fields: { name: field("Ada", required) }, onSubmit: (values) => values.name });
    const { form, dispose } = mountDefinition(withPlan(definition, (plan, given) => pipe(plan, changes(given))));
    form.field("name").setValue("Grace");
    expect(form.changes.count()).toBe(1);
    expect(await form.submit()).toMatchObject({ status: "succeeded", result: "Grace" });
    dispose();
    const before = form.changes.count();
    form.field("name").setValue("Lin");
    expect(form.changes.count()).toBe(before);
  });

  it("stops the checks, then cleans features up while the rows still work, once", async () => {
    const { definition, log, signals } = team();
    const last = feature({
      name: "last",
      setup: ({ onCleanup }, look: () => string) => onCleanup(() => { log.push(look()); }),
    });
    const { form, dispose } = mountDefinition(withPlan(definition, (plan, given) =>
      pipe(plan, last(() => `${given.rows("members").get().rows.length} rows, pending ${String(given.field("name").pending.get())}`))));
    form.field("name").setValue("Grace");
    dispose();
    dispose();
    expect(log).toEqual(["2 rows, pending false"]);
    expect(signals.map((signal) => signal?.aborted)).toEqual([true]);
    expect(await form.validate()).toEqual({ status: "cancelled" });
  });

  it("releases the checks when a feature's cleanup throws", () => {
    const { definition, signals } = team();
    const failure = new Error("cleanup");
    const failing = feature({ name: "failing", setup: ({ onCleanup }) => onCleanup(() => { throw failure; }) });
    const { form, dispose } = mountDefinition(withPlan(definition, (plan) => pipe(plan, failing())));
    form.field("name").setValue("Grace");
    expect(dispose).toThrow(failure);
    expect(signals[0]?.aborted).toBe(true);
  });

  it("releases the checks when a setup throws", () => {
    const { definition, log, signals } = team();
    const failure = new Error("setup");
    const edits = feature({ name: "edits", setup: (_context, edit: () => void) => { edit(); } });
    expect(() => mountDefinition(withPlan(definition, (plan, form) =>
      addFeature(addFeature(pipe(plan, edits(() => { form.field("name").setValue("Grace"); })), logged("a", log)), broken(failure))))).toThrow(failure);
    expect(log).toEqual(["a set up", "a cleaned up"]);
    expect(signals.map((signal) => signal?.aborted)).toEqual([true]);
  });

  it.each(["rows", "validate", "submit"])("refuses the form's own name %s before any setup, with rows", (name) => {
    const { definition, log } = team();
    expect(() => mountDefinition(withPlan(definition, (plan) => addFeature(plan, logged(name, log))))).toThrow(`Feature name "${name}" is reserved.`);
    expect(log).toEqual([]);
  });
});
