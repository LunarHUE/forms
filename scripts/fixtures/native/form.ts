/// <reference lib="dom" />
// A native form over the 0.3 form state: plain HTML controls, no framework and
// no field handles. It is a consumer of the internals, not a proposed API.
// scripts/size-native.mjs measures it, and scripts/native.test.ts runs it.
import { own } from "../../../packages/core/src/internal/equality.js";
import { createFormState, type FormState } from "../../../packages/core/src/internal/form-state.js";

/**
 * Rejects fields a control can't hold. Markup isn't typed, so a field must take
 * any string or either boolean. A literal union would let a wrong one through.
 */
export type NativeValues<V> = { readonly [K in keyof V]: string extends V[K] ? string : boolean extends V[K] ? boolean : never };

export interface NativeFormOptions<V> {
  /**
   * A boolean field binds a checkbox. A string field binds a text input,
   * textarea or single select. Radio groups aren't supported, and controls
   * with other names are left alone.
   */
  readonly defaultValues: V;
  /** Runs on a submit that passed the browser's own validation. */
  readonly onSubmit: (values: Readonly<V>) => void;
}

export interface NativeForm<V> extends FormState<V> {
  /** Stops both directions. The controls keep what they show. */
  dispose(this: void): void;
}

type Values = Record<string, string | boolean>;

/** The controls a field can bind. A select has no `defaultValue`, and only an input has `checked`. */
interface Control {
  readonly name: string;
  value: string | boolean;
  checked: string | boolean;
  readonly defaultValue?: string;
  readonly defaultChecked: boolean;
  ariaInvalid: string | null;
}

/**
 * Keeps the named controls of `element` and a form state equal. What the user
 * entered before this ran wins over `defaultValues`, and counts as an edit.
 */
export function createNativeForm<V extends NativeValues<V>>(
  element: HTMLFormElement,
  { defaultValues, onSubmit }: NativeFormOptions<V>,
): NativeForm<V> {
  // Every value is a string or a boolean, so `equalValues` would add nothing.
  const form = createFormState<V>(defaultValues, Object.is);
  // Fields are matched to controls by name at runtime. `NativeValues` made each field take what its control holds.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const state = form as unknown as FormState<Values>;

  /** Calls `fn` with each target that is bound to a field, and the property that holds the field's value. */
  const each = (targets: Iterable<unknown>, fn: (control: Control, property: "checked" | "value") => void) => {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    for (const control of targets as Iterable<Control>) {
      const value = own(defaultValues, control.name);
      if (value !== undefined) fn(control, typeof value === "boolean" ? "checked" : "value");
    }
  };
  const pull = (targets: Iterable<unknown>) =>
    each(targets, (control, property) => state.setValue(control.name, control[property]));

  /**
   * Shows the fields that differ from `previous`, or all of them. A control
   * whose field didn't change may hold autofill the state hasn't seen.
   */
  const push = (previous?: { readonly values: Readonly<Values> }) => {
    const { values, errors } = state.get();
    each(element.elements, (control, property) => {
      const value = values[control.name];
      // The caret stays when this is what the control already holds.
      if (value !== undefined && value !== previous?.values[control.name]) control[property] = value;
      control.ariaInvalid = errors[control.name] ? "true" : null;
    });
  };

  const listeners: Record<string, (event: Event) => void> = {
    input: ({ target }) => pull([target]),
    focusout: ({ target }) => each([target], ({ name }) => state.setTouched(name)),
    submit(event) {
      event.preventDefault();
      // Some autofill changes controls without an event.
      state.run(() => pull(element.elements));
      // The state holds what it was given. Only its snapshots are deeply readonly.
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion
      onSubmit(form.get().values as Readonly<V>);
    },
    reset(event) {
      // The browser would go back to the markup, not to the baseline.
      event.preventDefault();
      state.reset();
      push();
    },
  };

  each(element.elements, (control, property) => {
    const { [property]: now, defaultValue = now, defaultChecked } = control;
    if (now !== (property === "checked" ? defaultChecked : defaultValue)) pull([control]);
  });
  push();
  const unsubscribe = state.subscribe((_, previous) => push(previous));
  const entries = Object.entries(listeners);
  entries.forEach(([type, listener]) => element.addEventListener(type, listener));

  return {
    ...form,
    dispose() {
      unsubscribe();
      entries.forEach(([type, listener]) => element.removeEventListener(type, listener));
    },
  };
}
