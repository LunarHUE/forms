import { describe, expect, it, vi } from "vitest";
import { defineForm } from "../define/definition.js";
import { mount } from "../define/mount.js";
import { pipe } from "../define/pipe.js";
import { equalValues } from "../internal/equality.js";
import { createFieldHandles, type FieldHandles } from "../internal/field-handle.js";
import { createFormState, type FormState } from "../internal/form-state.js";
import { createSubmissionEngine } from "../submission/engine.js";
import { type Connection, connection } from "./connection.js";
import { feature, type FeatureContext } from "./feature.js";
import { featurePlan, type FeaturePlan, installFeatures } from "./plan.js";

interface Values {
  readonly name: string;
}
interface Form {
  readonly field: FieldHandles<Values>;
  save(): Promise<unknown>;
}
type Connected = FeatureContext<{ readonly connection: Connection }>;

const base = featurePlan<Form>({ field: true, save: true });
const makeState = () => createFormState<Values>({ name: "" }, equalValues);

/** Mounts `features` on a form with one field and a submission that never settles by itself. */
function mountName<Features extends object>(features: FeaturePlan<Form, Features>, state: FormState<Values> = makeState()) {
  return mount({
    definition: defineForm({ defaultValues: { name: "" }, onSubmit: () => new Promise<string>(() => {}) }),
    features,
    engine: createSubmissionEngine,
    createStore: () => ({
      store: state,
      hooks: {
        prepare: (_signal, _intent: string) => ({ input: state.get().values, output: state.get().values }),
        publish: () => {},
      },
    }),
    createForm: (store, submission): Form => ({ field: createFieldHandles(store), save: () => submission.submit("save") }),
  });
}

/** Records the names typed while connected. Its entries outlive a disconnect. */
const history = feature({
  name: "history",
  requires: ["connection"],
  setup: ({ form, onCleanup }: Connected, state: FormState<Values>) => {
    const entries: string[] = [];
    onCleanup(form.connection.add(() => state.subscribe(({ values }) => { entries.push(values.name); })));
    return { entries };
  },
});

/** A feature with one resource, which logs `+name` and `-name`. */
const logged = <const Name extends string>(name: Name, log: string[]) => (plan: FeaturePlan<Form, { readonly connection: Connection }>) =>
  pipe(plan, feature({
    name: "resource",
    requires: ["connection"],
    setup: ({ form, onCleanup }: Connected) => {
      onCleanup(form.connection.add(() => {
        log.push(`+${name}`);
        return () => { log.push(`-${name}`); };
      }));
    },
  })());

/** A mounted form's connection, and a way to add resources that log. */
function setup() {
  const log: string[] = [];
  const { form, dispose } = mountName(pipe(base, connection()));
  const add = (name: string, { onStart, onStop }: { onStart?: () => void; onStop?: () => void } = {}) =>
    form.connection.add(() => {
      log.push(`+${name}`);
      onStart?.();
      return () => {
        log.push(`-${name}`);
        onStop?.();
      };
    });
  /** What was logged since the last call. */
  const flush = () => log.splice(0);
  return { ...form.connection, add, dispose, flush };
}

describe("reconnecting a mounted form", () => {
  it("restarts what features hold and keeps the form, its handles, state and APIs", () => {
    const state = makeState();
    const { form, dispose } = mountName(pipe(base, connection(), history(state)), state);
    const { connection: link, history: api } = form;
    const name = form.field("name");
    const listener = vi.fn<() => void>();
    name.subscribe(listener);

    name.setValue("before");
    expect(api.entries).toEqual([]);
    for (const cycle of ["1", "2", "3"]) {
      link.connect();
      name.setValue(`on ${cycle}`);
      link.disconnect();
      name.setValue(`off ${cycle}`);
    }
    // One entry for each connected edit, so no subscription piled up.
    expect(api.entries).toEqual(["on 1", "on 2", "on 3"]);
    expect(name.get()).toMatchObject({ value: "off 3", dirty: true });
    expect(listener).toHaveBeenCalledTimes(7);
    expect(form.field("name")).toBe(name);
    expect(form.history).toBe(api);
    expect(form.connection).toBe(link);

    link.connect();
    dispose();
    link.connect();
    name.setValue("late");
    expect(api.entries).toEqual(["on 1", "on 2", "on 3"]);
  });

  it("leaves the pending submission to whoever mounted the form", async () => {
    const { form, dispose } = mountName(pipe(base, connection()));
    form.connection.connect();
    const saving = form.save();
    form.connection.disconnect();
    form.connection.connect();
    expect(form.save()).toBe(saving);
    dispose();
    expect(await saving).toEqual({ status: "cancelled", intent: "save" });
  });

  it("keeps two mounts of one plan apart", () => {
    const log: string[] = [];
    const plan = pipe(base, connection(), logged("a", log));
    const first = mountName(plan);
    const second = mountName(plan);
    first.form.connection.connect();
    second.dispose();
    expect(log).toEqual(["+a"]);
    first.dispose();
    expect(log).toEqual(["+a", "-a"]);
  });

  it("starts nothing when a later setup throws", () => {
    const log: string[] = [];
    const failure = new Error("no storage");
    let link: Connection | undefined;
    const broken = feature({
      name: "broken",
      requires: ["connection"],
      setup: ({ form }: Connected) => {
        link = form.connection;
        throw failure;
      },
    });
    const plan = pipe(base, connection(), logged("a", log), broken());
    expect(() => mountName(plan)).toThrow(failure);
    link?.connect();
    expect(link).toBeDefined();
    expect(log).toEqual([]);
  });

  it("needs a form that something disposes", () => {
    expect(() => installFeatures(pipe(featurePlan<object>({}), connection()), {})).toThrow("nothing disposes it");
  });
});

describe("resources", () => {
  it("start in order, stop in reverse, and ignore repeated calls", () => {
    const { add, connect, disconnect, flush } = setup();
    add("a");
    add("b");
    disconnect();
    expect(flush()).toEqual([]);
    connect();
    connect();
    expect(flush()).toEqual(["+a", "+b"]);
    disconnect();
    disconnect();
    expect(flush()).toEqual(["-b", "-a"]);
    connect();
    expect(flush()).toEqual(["+a", "+b"]);
  });

  it("start at once when added while connected, and are gone once removed", () => {
    const { add, connect, disconnect, flush } = setup();
    connect();
    const removeA = add("a");
    const removeB = add("b");
    expect(flush()).toEqual(["+a", "+b"]);
    removeA();
    removeA();
    expect(flush()).toEqual(["-a"]);
    disconnect();
    removeB();
    connect();
    expect(flush()).toEqual(["-b"]);
  });

  it("stop once when the form is disposed, also those that nobody removes", () => {
    const { add, connect, disconnect, dispose, flush } = setup();
    const remove = add("a");
    connect();
    dispose();
    expect(flush()).toEqual(["+a", "-a"]);
    dispose();
    disconnect();
    connect();
    remove();
    expect(flush()).toEqual([]);
    expect(() => add("b")).toThrow("A feature can't add a resource after its form is disposed.");
    expect(flush()).toEqual([]);
  });

  it("are still there for the cleanups of features that require them", () => {
    const log: string[] = [];
    const saver = feature({
      name: "saver",
      requires: ["resource"],
      setup: ({ onCleanup }: FeatureContext<{ readonly resource: unknown }>) => onCleanup(() => { log.push("save"); }),
    });
    const { form, dispose } = mountName(pipe(base, connection(), logged("a", log), saver()));
    form.connection.connect();
    dispose();
    expect(log).toEqual(["+a", "save", "-a"]);
  });
});

describe("failures", () => {
  it("stops what had started when one can't start, and tries all again on the next connect", () => {
    const { add, connect, flush } = setup();
    const failure = new Error("offline");
    let broken = true;
    add("a", { onStop: () => { throw new Error("later"); } });
    add("b", { onStart: () => { if (broken) throw failure; } });
    add("c");
    expect(connect).toThrow(failure);
    expect(flush()).toEqual(["+a", "+b", "-a"]);
    broken = false;
    connect();
    expect(flush()).toEqual(["+a", "+b", "+c"]);
  });

  it("doesn't retry when a stop connects again after a failed start", () => {
    const { add, connect, disconnect, flush } = setup();
    add("a", { onStop: () => { connect(); } });
    add("b", { onStart: () => { throw new Error("offline"); } });
    expect(connect).toThrow("offline");
    expect(flush()).toEqual(["+a", "+b", "-a"]);
    // The form is disconnected, so adding another starts nothing.
    add("c");
    disconnect();
    expect(flush()).toEqual([]);
  });

  it("drops only the added one when it can't start on a connected form", () => {
    const { add, connect, disconnect, flush } = setup();
    add("a");
    connect();
    expect(() => add("b", { onStart: () => { throw new Error("offline"); } })).toThrow("offline");
    expect(flush()).toEqual(["+a", "+b"]);
    disconnect();
    connect();
    expect(flush()).toEqual(["-a", "+a"]);
  });

  it("stops the rest when some throw, then throws the first error once", () => {
    const { add, connect, disconnect, flush } = setup();
    add("a");
    add("b", { onStop: () => { throw new Error("second"); } });
    add("c", { onStop: () => { throw new Error("first"); } });
    connect();
    expect(disconnect).toThrow("first");
    expect(flush()).toEqual(["+a", "+b", "+c", "-c", "-b", "-a"]);
    disconnect();
    connect();
    expect(flush()).toEqual(["+a", "+b", "+c"]);
  });

  it("throws from dispose after stopping everything", () => {
    const { add, connect, dispose, flush } = setup();
    add("a");
    add("b", { onStop: () => { throw new Error("socket"); } });
    connect();
    expect(dispose).toThrow("socket");
    expect(flush()).toEqual(["+a", "+b", "-b", "-a"]);
  });
});

describe("calls made while resources start and stop", () => {
  it("stops on a disconnect made by a start, with the one that made it", () => {
    const { add, connect, disconnect, flush } = setup();
    add("a");
    add("b", { onStart: () => { disconnect(); } });
    add("c");
    connect();
    expect(flush()).toEqual(["+a", "+b", "-b", "-a"]);
  });

  it("starts again on a connect made by a stop, never twice at once", () => {
    const { add, connect, disconnect, flush } = setup();
    let again = true;
    add("a");
    add("b", {
      onStop: () => {
        if (again) connect();
        again = false;
      },
    });
    connect();
    flush();
    disconnect();
    expect(flush()).toEqual(["-b", "+b"]);
    disconnect();
    expect(flush()).toEqual(["-b", "-a"]);
  });

  it("stops a resource that a start removes or that disposes the form", () => {
    const { add, connect, dispose, flush } = setup();
    const remove = add("a", { onStart: () => { remove(); } });
    add("b", { onStart: () => { dispose(); } });
    add("c");
    connect();
    expect(flush()).toEqual(["+a", "-a", "+b", "-b"]);
    connect();
    expect(flush()).toEqual([]);
  });

  it("starts one that a start adds, after the others", () => {
    const { add, connect, disconnect, flush } = setup();
    let nested: (() => void) | undefined;
    add("a", { onStart: () => { nested ??= add("nested"); } });
    add("b");
    connect();
    expect(flush()).toEqual(["+a", "+b", "+nested"]);
    disconnect();
    nested?.();
    connect();
    expect(flush()).toEqual(["-nested", "-b", "-a", "+a", "+b"]);
  });
});
