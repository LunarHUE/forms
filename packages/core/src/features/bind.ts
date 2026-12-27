import { equalValues, own as valueAt, sameEntries } from "../internal/equality.js";
import type { DeepReadonly } from "../value.js";
import type { Connection } from "./connection.js";
import { feature, type FeatureContext, type FeatureStep } from "./feature.js";
import type { AnyPatch, AnySnapshot, OriginJournal } from "./journal.js";
import type { OnCleanup } from "./plan.js";
import type { RebaseConflict, RebaseDecision } from "./rebase-plan.js";

/** What a binding needs of the form with the values `V`. Any form from the mount functions fits. */
export interface BindForm<V> {
  readonly "~storeField"?: BindForm<V>["field"];
  get(this: void): Pick<AnySnapshot, "values">;
  /** As in `FormState`. */
  beforeWrite(this: void, hook: (next: AnySnapshot, current: AnySnapshot) => void): () => void;
  // `never`, since a form's own keys and values are narrower than any wide type here.
  field(this: void, key: never): {
    readonly setValue: (this: void, value: never, options: { readonly replace: true; readonly edited: false }) => void;
  };
  reset(this: void, options: { readonly values: V }): void;
}

/** One changed top-level field, as the journal has it. Checking `key` narrows `before` and `after`. */
export type BindPatch<V> = {
  [K in keyof V & string]-?: {
    readonly member: "values";
    readonly key: K;
    readonly before: DeepReadonly<V>[K];
    readonly after: DeepReadonly<V>[K];
  };
}[keyof V & string];

/** What a binding takes: a store the app owns, seen as one value. The form shares that value, so replace it, never change it. */
export interface BindOptions<V> {
  /** Returns the outside value now. It must be the same object until the value changes. */
  get(this: void): V;
  /**
   * Takes the form's values after a transaction that changed them. `patches`
   * has every change since the last call that worked, in order, so a key can
   * be in it twice. With `initial: "form"`, the first call sends the defaults
   * without patches.
   *
   * A property, not a method, so that TypeScript refuses a store whose value
   * needs more keys than the form has, such as a whole state with actions.
   */
  readonly set: (this: void, values: V, patches: readonly BindPatch<V>[]) => void;
  /** Calls `listener` when the outside value may have changed. Returns the function that unsubscribes. */
  subscribe(this: void, listener: () => void): () => void;
  /**
   * Where the form starts. `"outside"`, the default, resets it to `get()` as
   * it is mounted, so a server render has that value too. `"form"` keeps the
   * form's defaults, and the first `connect` sends them out.
   */
  readonly initial?: "outside" | "form" | undefined;
}

interface BindNeeds {
  readonly journal: OriginJournal;
  readonly connection: Pick<Connection, "add">;
}

interface RebaseNeeds<V> extends BindNeeds {
  readonly rebase: (this: void, incoming: V, resolve: (conflict: RebaseConflict) => RebaseDecision) => unknown;
}

/** `BindOptions` of any form. */
interface LooseOptions extends Pick<BindOptions<object>, "get" | "subscribe" | "initial"> {
  readonly set: (this: void, values: object, patches: readonly AnyPatch[]) => void;
}

/** Keeps the form and the store in step. `write` puts an outside value into the form. `edits` are those that haven't gone out and came after it. */
function createBinding<V extends object>(
  { journal, connection }: BindNeeds,
  onCleanup: OnCleanup,
  form: BindForm<V>,
  options: BindOptions<V>,
  write: (value: V, edits: readonly AnyPatch[]) => void,
): void {
  // The same store behind loose types. All it gets are the form's own values and patches.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const { get, set, subscribe, initial } = options as unknown as LooseOptions;
  const own = {};
  // The outside value each state of the form was last in step with. A rollback puts
  // back an earlier state, and so the value from before it.
  const marks = new WeakMap<object, object>();
  const seen = () => marks.get(form.get());
  // What `set` got while `get` doesn't return it yet, as with a store that writes later.
  let awaited: object | undefined;
  let pending: AnyPatch[] = [];
  let connected = false;
  let sending = false;
  // How often the store called while `set` ran.
  let notices = 0;

  const mark = (value: object) => {
    marks.set(form.get(), value);
    awaited = undefined;
  };

  const take = (value: object, edits: readonly AnyPatch[] = []) => {
    journal.runAs(own, () => {
      // `get` returns the form's own type.
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion
      write(value as V, edits);
      mark(value);
    });
  };

  const send = () => {
    const { values } = form.get();
    const last = seen();
    const patches = pending;
    pending = [];
    sending = true;
    notices = 0;
    try {
      set(values, patches);
    } catch (error) {
      const value = get();
      // It may have thrown after it stored the values, as when another listener of the store throws.
      if (last && value !== last) mark(value);
      else pending = [...patches, ...pending];
      throw error;
    } finally {
      sending = false;
    }
    const value = get();
    // A store can have keys that the form doesn't.
    const arrived = Object.keys(values).every((key) => equalValues(valueAt(value, key), valueAt(values, key)));
    // The first call is about these values, also when `set` adjusts them. After a second one, something else changed the store.
    if (!arrived && notices > 1) take(value);
    else {
      mark(value);
      if (!arrived) awaited = values;
    }
  };

  /** Takes the outside value if it changed. */
  const catchUp = (edits?: readonly AnyPatch[]) => {
    const last = seen();
    const value = get();
    // Without `last`, the form's defaults haven't gone out yet.
    if (!last || value === last) return;
    if (awaited && equalValues(value, awaited)) mark(value);
    else take(value, edits);
  };

  /** Sends what changed, unless the form only has what came from the store. */
  const flush = () => {
    if (sending) return;
    // More can come in while `set` runs on `connect`.
    while (pending.length > 0) {
      // The store may have changed without a call yet, as a Solid signal does until it flushes.
      if (connected) catchUp(pending);
      const last = seen();
      if (last && sameEntries(form.get().values, last)) pending = [];
      else send();
    }
  };

  const listener = () => {
    if (!connected) return;
    if (sending) notices++;
    else catchUp();
  };

  onCleanup(form.beforeWrite((next, current) => {
    const value = marks.get(current);
    if (value) marks.set(next, value);
  }));
  if (initial !== "form") {
    const value = options.get();
    form.reset({ values: value });
    mark(value);
  }
  onCleanup(journal.subscribe(({ origin, after, patches }) => {
    if (origin !== own) pending.push(...patches.filter(({ member }) => member === "values"));
    // Otherwise an earlier subscriber has written since, and that transaction comes next.
    if (sameEntries(after.values, form.get().values)) flush();
  }));
  onCleanup(connection.add(() => {
    connected = true;
    let unsubscribe: (() => void) | undefined;
    const stop = () => {
      connected = false;
      unsubscribe?.();
    };
    try {
      unsubscribe = subscribe(listener);
      if (seen()) listener();
      else {
        send();
        flush();
      }
    } catch (error) {
      stop();
      throw error;
    }
    return stop;
  }));
}

const keepDirty = ({ dirty }: RebaseConflict): RebaseDecision => (dirty ? "keep" : "take");

/**
 * Keeps the form's values in step with a store the app owns. Only the values
 * are copied, both ways. Errors, flags and the rest stay the form's.
 *
 * ```ts
 * const { form } = mountForm({
 *   definition,
 *   engine,
 *   features: (plan, form) =>
 *     pipe(plan, journal(), connection(), bind(form, { get: store.get, set: store.set, subscribe: store.subscribe })),
 * });
 * form.connection.connect();
 * ```
 *
 * It finds the journal and the connection by name. Put it before features that
 * record or save edits, so that they start from the outside value.
 *
 * **Start.** The form is reset to the outside value, which is then its
 * baseline. `reset({ to: "initial" })` still goes to the definition's
 * `defaultValues`, so read those from the store too if you use it.
 *
 * **Out.** Each transaction that changes values calls `set` once, also while
 * disconnected. A write by the binding itself isn't sent back.
 *
 * **In.** While connected, a change of the store replaces the form's values in
 * one transaction. It isn't a user edit, and the baseline stays. `connect`
 * catches up with what changed before it. To keep edits, use `bindRebase`.
 * If an edit comes before the store tells of its change, the form takes the
 * change first, except for the fields just edited, and then sends both.
 *
 * **During `set`.** The store's first call of the listener is taken for the
 * echo, even if `set` stored something else, so a store that trims a text
 * doesn't change what somebody types. When it calls again and has other values
 * in the end, the form takes them.
 *
 * **Errors.** If `set` throws, the form keeps its values, and the write that
 * caused it throws after every other listener ran. The next one that changes
 * values sends all of them, with the patches of both.
 *
 * **Rollback.** An outside change inside a `run` that throws is rolled back in
 * the form only. The form takes it again with its next edit, the store's next
 * call or `connect`. An edit made while disconnected overwrites it.
 */
export const bind = <V extends object>(form: BindForm<V>, options: BindOptions<NoInfer<V>>): FeatureStep<"bind", BindNeeds, undefined> =>
  feature({
    name: "bind",
    requires: ["journal", "connection"],
    setup({ form: features, onCleanup }: FeatureContext<BindNeeds>): undefined {
      createBinding(features, onCleanup, form, options, (value, edits) => {
        for (const key of Object.keys({ ...form.get().values, ...value })) {
          if (edits.some((edit) => edit.key === key)) continue;
          // The store has the form's type. An updater, since a value may itself be a function.
          // oxlint-disable-next-line typescript/no-unsafe-type-assertion
          (form["~storeField"] ?? form.field)(key as never).setValue((() => valueAt(value, key)) as never, { replace: true, edited: false });
        }
      });
    },
  })();

/**
 * `bind` whose outside changes go through the form's `rebase` feature. That
 * moves the baseline to the outside value and asks `resolve` about each place
 * that differs. By default dirty ones stay and the rest is taken.
 *
 * ```ts
 * features: (plan, form, update) =>
 *   pipe(plan, journal(), connection(), rebase(form, update), bindRebase(form, options)),
 * ```
 *
 * What stays goes out with the next edit of the form. A separate function, so
 * that a form with `bind` doesn't need `rebase`. Its name on the form is also
 * `bind`, since a form has one binding.
 */
export const bindRebase = <V extends object>(
  form: BindForm<V>,
  options: BindOptions<NoInfer<V>>,
  resolve: (conflict: RebaseConflict) => RebaseDecision = keepDirty,
): FeatureStep<"bind", RebaseNeeds<V>, undefined> =>
  feature({
    name: "bind",
    requires: ["journal", "connection", "rebase"],
    setup({ form: features, onCleanup }: FeatureContext<RebaseNeeds<V>>): undefined {
      createBinding(features, onCleanup, form, options, (value) => { features.rebase(value, resolve); });
    },
  })();
