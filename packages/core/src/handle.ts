import type { DeepReadonly, LeafValue } from "./value.js";

/**
 * Options every write command takes. Every write counts as a user edit
 * unless it opts out: a user edit clears the field's user errors and runs its
 * checks when the form checks on input.
 */
export interface WriteOptions {
  /** Pass false for a write that is not a user edit, such as loading data. Defaults to true. */
  readonly edited?: boolean;
}

/** Options for an object field's `setValue` when it merges. */
export interface MergeOptions extends WriteOptions {
  /** False or missing: merge the patch into the current value. */
  readonly replace?: false;
}

/** Options for an object field's `setValue` when it replaces. */
export interface ReplaceOptions extends WriteOptions {
  /** True: replace the whole value, dropping keys the new value lacks. */
  readonly replace: true;
}

/** Options for `reset`. */
export interface ResetOptions {
  /**
   * `"baseline"` (the default) goes back to the current baseline, which
   * rebase can move. `"initial"` goes back to the value the form started with.
   */
  readonly to?: "baseline" | "initial";
}

/**
 * Options for the form's `reset`: `to` names the value to go back to, and
 * `values` gives new values that also become the baseline. Pass one or the
 * other.
 */
export type FormResetOptions<V> = (ResetOptions & { readonly values?: never }) | ResetValues<V>;

/** `reset` options that set new values and move the baseline to them. */
export interface ResetValues<V> {
  /**
   * The values the form takes. They become the baseline, so the form is
   * clean afterwards and a later `reset()` comes back to them. The initial
   * value stays the one the form started with.
   */
  readonly values: V;
  readonly to?: never;
}

/** The patch an object field merges: any subset of one member's keys. */
export type Patch<V> = V extends object ? Partial<V> : never;

// No write changes its argument, so each one also takes the readonly value a
// field state holds. The NoInfer keeps write parameters out of inference.

/** Writes a new value, or the result of calling an updater with the current value. */
type SetLeaf<V> = (value: NoInfer<V | DeepReadonly<V>> | ((previous: V) => V), options?: WriteOptions) => void;

/** Replaces the whole array. */
type SetArray<V> = (value: NoInfer<V | DeepReadonly<V>>, options?: WriteOptions) => void;

interface SetObject<V> {
  /** Replaces the whole value. */
  (value: NoInfer<V | DeepReadonly<V>>, options: ReplaceOptions): void;
  /**
   * Merges `patch` into the current value, one level deep. Merging into a
   * missing object starts from an empty one.
   */
  (patch: NoInfer<Patch<V | DeepReadonly<V>>>, options?: MergeOptions): void;
}

/** Writes a value of any type. On an object it merges unless `replace` is true. */
type SetAny = (value: unknown, options?: WriteOptions & { readonly replace?: boolean }) => void;

/**
 * The `setValue` of a field whose value is a `V`. A leaf takes a value or an
 * updater, an array takes a whole array, and an object takes a patch, or a
 * whole value with `replace: true`. `null` and `undefined` in `V` don't change
 * the choice. A union that mixes leaves with objects or arrays is a leaf.
 */
export type SetValue<V> = SetterFor<V, V>;

/**
 * Picks the setter for `All`, one member `V` of it at a time.
 *
 * It distributes over `V` for generic values. TypeScript reads a deferred
 * conditional type that distributes over its check type through that type's
 * constraint, so for `T["name"]` with `T extends { name: string }` the branch
 * for `string` applies. Each branch takes its value type from `All`, so a
 * union still gets one setter for all of it. A branch for a member that
 * doesn't decide the kind gives `never`.
 */
type SetterFor<V, All> = V extends null | undefined
  ? [KindsOf<All>] extends [never]
    ? SetLeaf<All>
    : never
  : 0 extends 1 & V
    ? SetAny
    : V extends LeafValue
      ? SetLeaf<V | All>
      : V extends readonly unknown[]
        ? [KindsOf<All>] extends ["array"]
          ? SetArray<All>
          : never
        : // Not `unknown extends V`: for a constraint TypeScript keeps a true
          // branch whose extends type its check type might hold, which would
          // add `SetAny` to every object's setter.
          V extends object
          ? // "leaf" is checked against the kinds, not the other way, so a
            // generic `All` leaves both branches open.
            "leaf" extends KindsOf<All>
            ? never
            : SetObject<All>
          : SetAny;

/** The kinds the members of `V` ask for, ignoring `null` and `undefined`. */
type KindsOf<V> = V extends null | undefined ? never : V extends LeafValue ? "leaf" : V extends readonly unknown[] ? "array" : "object";
