import { describe, expect, it, vi } from "vitest";
import type { FormError } from "../errors.js";
import { field, validate } from "../fields/field.js";
import { equalValues } from "../internal/equality.js";
import { createFormState } from "../internal/form-state.js";
import { createSubmissionEngine } from "../submission/engine.js";
import { createEditSelector, validateWith } from "./dependencies.js";
import { createValidationTiming, type ValidationTimingOptions } from "./timing.js";

interface Account {
  password: string;
  confirm: string;
  name: string;
  /** Has no declaration. */
  plan: string;
}

const error = (message: string) => ({ message });
const required = (value: string) => (value ? undefined : error("Required"));
const matches = (confirm: string, { password }: { password: string }) =>
  confirm === password ? undefined : error("Passwords differ");

const initial: Account = { password: "", confirm: "", name: "", plan: "free" };
const fields = {
  password: field("", validate(required)),
  confirm: field("", validateWith(["password"], matches)),
  name: field("", validate(required)),
};
const affected = createEditSelector(fields, initial);

function make(options?: ValidationTimingOptions<Account, typeof fields>) {
  const form = createFormState(initial, equalValues);
  const timing = createValidationTiming(form, fields, { affected, ...options });
  const listener = vi.fn<() => void>();
  form.subscribe(listener);
  return { form, timing, listener };
}

/** Whether an edit checks `name`. Rolls its edits back. */
function isChecked({ form, timing }: Pick<ReturnType<typeof make>, "form" | "timing">): boolean {
  const failed: boolean[] = [];
  expect(() => {
    form.run(() => {
      // Both, since an unchecked field keeps the issue it has.
      for (const name of ["x", ""]) {
        // One of the two may already be the value, which would check nothing.
        form.setValue("name", "other", { edited: false });
        timing.edit("name", name, { edited: false });
        failed.push(form.get().issues.name !== undefined);
      }
      throw new Error("probe");
    });
  }).toThrow("probe");
  return !failed[0] && failed[1] === true;
}

/** Its `name` has a value, so checking it passes and changes nothing. */
function makePassing() {
  const made = make();
  made.form.reset({ values: { ...initial, name: "Ada" } });
  made.listener.mockClear();
  return made;
}

describe("the first check", () => {
  it("comes with a blur by default, and every edit after it checks again", () => {
    const { form, timing, listener } = make();
    timing.edit("name", "Ada");
    timing.edit("name", "");
    expect(form.get().issues).toEqual({});

    listener.mockClear();
    timing.blur("name");
    expect(listener).toHaveBeenCalledTimes(1);
    expect(form.get().touched).toEqual({ name: true });
    expect(form.get().issues).toEqual({ name: [error("Required")] });

    timing.edit("name", "Grace");
    expect(form.get().issues).toEqual({});
    timing.edit("name", "");
    expect(form.get().issues).toEqual({ name: [error("Required")] });
  });

  it("comes with a user edit for \"input\"", () => {
    const { form, timing, listener } = make({ on: "input" });
    timing.blur("name");
    timing.edit("name", "Ada", { edited: false });
    timing.edit("name", "", { edited: false });
    expect(form.get().issues).toEqual({});

    timing.edit("name", "Ada");
    listener.mockClear();
    // Not a user edit, but the field has been checked by now.
    timing.edit("name", "", { edited: false });
    expect(listener).toHaveBeenCalledTimes(1);
    expect(form.get().issues).toEqual({ name: [error("Required")] });
  });

  it("comes only with validate for \"submit\"", () => {
    const { form, timing } = make({ on: "submit" });
    timing.edit("name", "Ada");
    timing.edit("name", "");
    timing.blur("name");
    expect(form.get().issues).toEqual({});
    expect(timing.validate()).toBe(false);
    timing.edit("name", "Ada");
    expect(form.get().issues).toEqual({ password: [error("Required")] });
  });

  it("isn't repeated by a later blur", () => {
    const check = vi.fn<(value: string) => undefined>();
    const form = createFormState({ name: "" }, equalValues);
    const timing = createValidationTiming(form, { name: field("", validate(check)) });
    timing.blur("name");
    timing.blur("name");
    expect(check).toHaveBeenCalledTimes(1);
    timing.edit("name", "a");
    expect(check).toHaveBeenCalledTimes(2);
    timing.edit("name", "a");
    expect(check).toHaveBeenCalledTimes(2);
  });
});

describe("dependent fields", () => {
  it("are checked in the same commit as the edit, with its value", () => {
    const { form, timing, listener } = make();
    timing.edit("password", "a");
    timing.edit("confirm", "a");
    timing.blur("confirm");
    expect(form.get().issues).toEqual({});

    listener.mockClear();
    timing.edit("password", "b");
    expect(listener).toHaveBeenCalledTimes(1);
    expect(form.get().values.password).toBe("b");
    expect(form.get().issues).toEqual({ confirm: [error("Passwords differ")] });
    timing.edit("password", "a");
    expect(form.get().issues).toEqual({});
  });

  it("wait for their own first check", () => {
    const { form, timing } = make({ on: "input" });
    timing.edit("password", "a");
    expect(form.get().issues).toEqual({});
    timing.edit("confirm", "b");
    expect(form.get().issues).toEqual({ confirm: [error("Passwords differ")] });
  });

  it("aren't checked without a selector", () => {
    const { form, timing } = make({ affected: undefined });
    expect(timing.validate(["confirm"])).toBe(true);
    timing.edit("password", "b");
    expect(form.get().issues).toEqual({});
  });

  it("may read a field that wasn't declared", () => {
    const seats = {
      name: field("", validateWith(["plan"], (name: string, { plan }: { plan: string }) =>
        plan === "team" && !name ? error("Name the team") : undefined)),
    };
    const form = createFormState(initial, equalValues);
    const timing = createValidationTiming(form, seats, { on: "input", affected: createEditSelector(seats, initial) });
    timing.blur("plan");
    expect(timing.validate()).toBe(true);
    timing.edit("plan", "team");
    expect(form.get().issues).toEqual({ name: [error("Name the team")] });
  });
});

describe("the work of an edit", () => {
  it("doesn't read through the checked fields unless it adds one", () => {
    class Unread extends Map<string, undefined> {
      override [Symbol.iterator](): never {
        throw new Error("read through");
      }
    }
    for (const on of ["blur", "input", "submit"] as const) {
      const { form, timing } = make({ on });
      const record = new Unread();
      record.set("name", undefined).set("confirm", undefined);
      form.aside.current = record;
      timing.edit("name", "Ada");
      timing.edit("name", "");
      timing.edit("password", "a", { edited: false });
      expect(form.aside.current).toBe(record);
      expect(form.get().issues).toEqual({ name: [error("Required")], confirm: [error("Passwords differ")] });
    }
  });

  it("adds a first check to a copy, so a throw puts the old record back", () => {
    const { form, timing } = make({ on: "input" });
    timing.edit("name", "Ada");
    const record = form.aside.current;
    expect(() => {
      form.run(() => {
        timing.edit("password", "a");
        expect(form.aside.current).toEqual(new Map([["name", undefined], ["password", undefined]]));
        throw new Error("stop");
      });
    }).toThrow("stop");
    expect(form.aside.current).toBe(record);
    expect(record).toEqual(new Map([["name", undefined]]));
  });

  it("starts no validation when no affected field had its first check", () => {
    const state = createFormState(initial, equalValues);
    const run = vi.fn<(fn: () => unknown) => void>();
    const form: typeof state = {
      ...state,
      run: (fn) => {
        run(fn);
        return state.run(fn);
      },
    };
    const timing = createValidationTiming(form, fields, { affected });
    timing.validate(["name"]);
    run.mockClear();
    timing.edit("password", "a");
    timing.edit("plan", "team");
    // Only the run of each edit, and none from `validateFields`.
    expect(run).toHaveBeenCalledTimes(2);
    timing.edit("name", "Ada");
    expect(run).toHaveBeenCalledTimes(4);

    // Checked by the first helper, but this one doesn't declare it.
    timing.validate(["password"]);
    const other = createValidationTiming(form, { name: fields.name });
    run.mockClear();
    other.edit("password", "b");
    expect(run).toHaveBeenCalledTimes(1);
  });
});

describe("validate", () => {
  it("checks exactly a wizard step and leaves the other steps waiting", () => {
    const { form, timing } = make();
    timing.edit("confirm", "b");
    expect(timing.validate(["password"])).toBe(false);
    expect(form.get().issues).toEqual({ password: [error("Required")] });

    // `confirm` reads the password, but its step hasn't come yet.
    timing.edit("password", "a");
    expect(form.get().issues).toEqual({});
    expect(timing.validate(["password"])).toBe(true);
    expect(timing.validate(["confirm"])).toBe(false);
    expect(form.get().issues).toEqual({ confirm: [error("Passwords differ")] });
    expect(timing.validate([])).toBe(true);
  });

  it("blocks a submission until every field passes", async () => {
    const { form, timing } = make();
    const save = vi.fn<(values: unknown) => void>();
    const engine = createSubmissionEngine<unknown, unknown, undefined, never, void>({
      publish() {},
      prepare: () => {
        const { values } = form.get();
        return timing.validate() && { input: values, output: values };
      },
      execute: (values) => { save(values); },
    });
    expect(await engine.submit(undefined)).toMatchObject({ status: "invalid" });
    expect(form.get().issues).toEqual({ password: [error("Required")], name: [error("Required")] });
    expect(save).not.toHaveBeenCalled();

    timing.edit("name", "Ada");
    timing.edit("password", "a");
    // The submission was the first check of `confirm`.
    expect(form.get().issues).toEqual({ confirm: [error("Passwords differ")] });
    timing.edit("confirm", "a");
    expect(await engine.submit(undefined)).toMatchObject({ status: "succeeded" });
    expect(save.mock.calls).toEqual([[form.get().values]]);
  });
});

describe("user errors", () => {
  it("stay on checked fields, except the one the user edits", () => {
    const { form, timing } = make();
    timing.validate();
    form.setErrors("confirm", [error("From the server")]);
    form.setErrors("name", [error("Taken")]);
    timing.edit("password", "b");
    expect(form.get().errors).toEqual({
      confirm: [error("Passwords differ"), error("From the server")],
      name: [error("Required"), error("Taken")],
    });
    timing.edit("name", "Ada", { edited: false });
    expect(form.get().errors.name).toEqual([error("Taken")]);
    timing.edit("name", "Grace");
    expect(form.get().errors.name).toBeUndefined();
  });
});

describe("reset", () => {
  it("makes every field wait for its first check again", () => {
    const { form, timing, listener } = make();
    timing.validate();
    form.setErrors("name", [error("Taken")]);
    listener.mockClear();
    timing.reset({ values: { ...initial, name: "Ada" } });
    expect(listener).toHaveBeenCalledTimes(1);
    expect(form.get()).toMatchObject({ baseline: { name: "Ada" }, errors: {}, issues: {}, touched: {} });
    timing.edit("name", "");
    expect(form.get().issues).toEqual({});
    timing.blur("name");
    expect(form.get().issues).toEqual({ name: [error("Required")] });
  });

  it("has already happened when listeners run", () => {
    const { form, timing } = make();
    timing.validate();
    const stop = form.subscribe(() => {
      stop();
      timing.edit("name", "a");
      timing.edit("name", "");
    });
    timing.reset();
    expect(form.get().issues).toEqual({});
  });
});

describe("run", () => {
  it("makes several edits one commit", () => {
    const { form, timing, listener } = make();
    timing.validate();
    listener.mockClear();
    expect(timing.run(() => {
      timing.edit("password", "a");
      timing.edit("confirm", "a");
      return "done";
    })).toBe("done");
    expect(listener).toHaveBeenCalledTimes(1);
    expect(form.get().issues).toEqual({ name: [error("Required")] });
  });

  it("takes back the first checks and a reset along with the values", () => {
    const { form, timing, listener } = make();
    timing.validate(["password"]);
    const before = form.get();
    listener.mockClear();
    expect(() => {
      timing.run(() => {
        timing.reset();
        timing.blur("name");
        throw new Error("stop");
      });
    }).toThrow("stop");
    expect(form.get()).toBe(before);
    expect(listener).not.toHaveBeenCalled();
    timing.edit("name", "a");
    timing.edit("name", "");
    timing.edit("password", "a");
    // The blur of `name` never happened, and `password` is still being checked.
    expect(form.get().issues).toEqual({});
  });

  it("undoes an edit whose error can't be mapped", () => {
    const boom = new Error("boom");
    const throws = (value: string): undefined => {
      if (value) throw boom;
    };
    const mapError = vi.fn<() => FormError>(() => {
      throw new Error("unmapped");
    });
    const form = createFormState({ name: "" }, equalValues);
    const timing = createValidationTiming(form, { name: field("", validate(throws)) }, { on: "input", mapError });
    const before = form.get();
    expect(() => { timing.edit("name", "a"); }).toThrow("unmapped");
    expect(form.get()).toBe(before);
    expect(mapError).toHaveBeenCalledWith({ source: "thrown", message: "boom", path: ["name"], cause: boom });
    // The first check was undone too, so this write checks nothing.
    timing.edit("name", "b", { edited: false });
    expect(mapError).toHaveBeenCalledTimes(1);
  });

  it("keeps the commit and the first check when a listener throws", () => {
    const { form, timing } = make();
    const stop = form.subscribe(() => {
      stop();
      throw new Error("listener");
    });
    expect(() => { timing.blur("name"); }).toThrow("listener");
    expect(form.get().issues).toEqual({ name: [error("Required")] });
    timing.edit("name", "Ada");
    expect(form.get().issues).toEqual({});
  });
});

describe("the form's own reset and run", () => {
  it("forgets the first checks when the form resets", () => {
    const made = make();
    made.timing.validate();
    made.listener.mockClear();
    made.form.reset();
    expect(made.listener).toHaveBeenCalledTimes(1);
    expect(isChecked(made)).toBe(false);
  });

  it("forgets them when a pristine form resets and nothing else changes", () => {
    const made = makePassing();
    const before = made.form.get();
    expect(made.timing.validate(["name"])).toBe(true);
    expect(isChecked(made)).toBe(true);
    made.form.reset();
    expect(made.form.get()).toBe(before);
    expect(made.listener).not.toHaveBeenCalled();
    expect(isChecked(made)).toBe(false);
  });

  it("takes back a passing check that changed no state", () => {
    const made = makePassing();
    const before = made.form.get();
    expect(() => {
      made.form.run(() => {
        expect(made.timing.validate(["name"])).toBe(true);
        expect(made.form.get()).toBe(before);
        throw new Error("stop");
      });
    }).toThrow("stop");
    expect(isChecked(made)).toBe(false);
    expect(made.listener).not.toHaveBeenCalled();
  });

  it("puts back the first checks when a run that reset the form throws", () => {
    const made = makePassing();
    made.timing.validate(["name"]);
    expect(() => {
      made.form.run(() => {
        made.form.reset();
        expect(isChecked(made)).toBe(false);
        throw new Error("stop");
      });
    }).toThrow("stop");
    expect(isChecked(made)).toBe(true);
  });

  it("goes back to where a nested run started, and then to where the outer one did", () => {
    const made = makePassing();
    const { form, timing } = made;
    expect(() => {
      form.run(() => {
        timing.validate(["name"]);
        expect(() => {
          form.run(() => {
            form.reset();
            timing.validate(["password"]);
            throw new Error("inner");
          });
        }).toThrow("inner");
        expect(isChecked(made)).toBe(true);
        timing.edit("password", "a");
        timing.edit("password", "");
        expect(form.get().issues).toEqual({});
        throw new Error("outer");
      });
    }).toThrow("outer");
    expect(isChecked(made)).toBe(false);
  });

  it("keeps an outer run's checks when it catches a nested throw", () => {
    const made = makePassing();
    made.form.run(() => {
      made.timing.validate(["name"]);
      expect(() => made.form.run(() => {
        made.form.reset();
        throw new Error("inner");
      })).toThrow("inner");
    });
    expect(isChecked(made)).toBe(true);
  });

  it("keeps the first checks when a reset fails", () => {
    const made = make();
    const { form, timing } = made;
    timing.validate();
    const before = form.get();
    const release = form.beforeWrite(() => {
      throw new Error("refused");
    });
    expect(() => { form.reset(); }).toThrow("refused");
    release();
    expect(() => {
      form.reset({
        get values(): Account {
          throw new Error("getter");
        },
      });
    }).toThrow("getter");
    expect(form.get()).toBe(before);
    expect(isChecked(made)).toBe(true);
  });

  it("keeps a committed reset or check when a subscriber throws", () => {
    const made = make();
    const { form, timing } = made;
    const throwOnce = () => {
      const stop = form.subscribe(() => {
        stop();
        throw new Error("listener");
      });
    };
    throwOnce();
    expect(() => form.run(() => timing.validate())).toThrow("listener");
    expect(isChecked(made)).toBe(true);
    throwOnce();
    expect(() => { form.reset(); }).toThrow("listener");
    expect(form.get().issues).toEqual({});
    expect(isChecked(made)).toBe(false);
  });

  it("has already forgotten them when subscribers run, and keeps what they check", () => {
    const made = make();
    const { form, timing } = made;
    timing.validate();
    const stop = form.subscribe(() => {
      stop();
      expect(isChecked(made)).toBe(false);
      timing.validate(["name"]);
      throw new Error("listener");
    });
    expect(() => { form.reset(); }).toThrow("listener");
    expect(isChecked(made)).toBe(true);
  });

  it("adds each validated field to the ones before", () => {
    const made = makePassing();
    made.timing.validate(["name"]);
    made.timing.validate(["password"]);
    expect(isChecked(made)).toBe(true);
  });

  it("shares the first checks between helpers, each checking only its own fields", () => {
    const { form, timing } = make();
    const other = createValidationTiming(form, { name: fields.name });
    timing.validate();
    other.edit("password", "a");
    other.edit("password", "");
    other.edit("name", "Ada");
    expect(form.get().issues).toEqual({ password: [error("Required")] });
    form.reset();
    other.validate();
    timing.edit("name", "Ada");
    expect(form.get().issues).toEqual({});
  });
});

it("keeps two forms that share fields apart and subscribes to neither", () => {
  const state = createFormState(initial, equalValues);
  const subscribe = vi.fn<typeof state.subscribe>(state.subscribe);
  const watched = { ...state, subscribe };
  const first = createValidationTiming(watched, fields, { affected });
  const second = make();
  first.validate();
  expect(subscribe).not.toHaveBeenCalled();
  second.timing.edit("name", "a");
  second.timing.edit("name", "");
  expect(second.form.get().issues).toEqual({});
});
