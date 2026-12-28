import type { FormError } from "../errors.js";
import { own, valueAt } from "../internal/equality.js";
import type { StateHandle } from "../internal/field-handle.js";
import type { FormKey } from "../internal/form-state.js";
import { memo } from "../internal/memo.js";
import { written } from "../internal/write.js";
import type { Field } from "./field.js";
import type { FieldsetInput } from "./fieldset.js";
import { isNested, type Nesting } from "./nesting.js";
import { errorsAt, type FieldScope, pathOf, type RootField, scopedHandle, userErrorsAt } from "./scoped-handle.js";

// The rows need only these, which come without the nesting.
export { errorsAt, type FieldScope, pathOf, scopedHandle, userErrorsAt } from "./scoped-handle.js";

/**
 * What the handle of `N` has besides a plain one's members. Nothing unless `N` is a declared fieldset.
 * Every handle inside also has `Extra`, such as the `handleBlur` of a form with timed checks.
 */
export type NestedMembers<N, E = FormError, Extra = unknown> = N extends Field<unknown>
  ? unknown
  : {
      /** Returns the handle of a field in this fieldset, the same one on every call. */
      readonly field: FieldsetHandles<N, E, Extra>;
    };

/** The handles in the fieldset `F` by name. */
type HandlesOf<F, E, Extra> = { readonly [K in FormKey<FieldsetInput<F>>]: StateHandle<FieldsetInput<F>[K], E> & Extra & NestedMembers<F[K & keyof F], E, Extra> };

/**
 * Returns the handle of the field at `key` of the fieldset `F`. A nested
 * fieldset's handle has `field` too. A field whose value is an object doesn't.
 * For a union of keys it is one of their handles.
 */
export type FieldsetHandles<F, E = FormError, Extra = unknown> = (<K extends keyof HandlesOf<F, E, Extra>>(key: K) => HandlesOf<F, E, Extra>[K]) & {
  /**
   * Only a type. It is never set at runtime. TypeScript doesn't compare what a generic function returns for
   * each key, so without this the `field` of any fieldset would fit any other's.
   */
  readonly "~handles"?: HandlesOf<F, E, Extra>;
};

/** The names in `F` that are fieldsets. None for a fieldset without known names. */
export type GroupKey<F> = string extends keyof F ? never : { [K in keyof F & string]: F[K] extends Field<unknown> ? never : K }[keyof F & string];

/** The `field` of a form whose `F` has fieldsets in it. Any other form keeps its plain one. */
export type FieldsetMembers<F, E = FormError> = [GroupKey<F>] extends [never] ? object : { readonly field: FieldsetHandles<F, E> };

/** The field at `key` of the fieldset that `scope` is about. */
const inside = (scope: FieldScope, key: string): FieldScope => {
  const depth = scope.path().length;
  const holds = (error: object) => {
    const path = pathOf(error);
    return depth in path && String(path[depth]) === key;
  };
  return {
    ...scope,
    // One for each field, since the function is its identity.
    cell: () => scope.cell(),
    at: (member, state) => valueAt(scope.at(member, state), key),
    first: valueAt(scope.first, key),
    path: () => [...scope.path(), key],
    errorsIn: (state) => scope.errorsIn(state).filter(holds),
    set(change, options, path) {
      scope.set((group) => written(group, { [key]: change(valueAt(group, key)) }), options, [key, ...path]);
    },
  };
};

/** The `field` of a group's handle, which makes each handle on first access. */
const members: Nesting["members"] = (node, scope, form) => ({
  field: memo(new Map<string, object>(), (key) => scopedHandle(key, own(node, key), inside(scope, key), form)),
});

const fields: Nesting["fields"] = (declared, form) => {
  const started = form.get();
  let committed = started;
  form.subscribe((next) => {
    committed = next;
  });
  return memo(new Map<string, RootField>(), (key) => {
    const root = form.field(key);
    const node = own(declared, key);
    if (!isNested(node)) return root;
    const scope: FieldScope = {
      root,
      cell: form.get,
      has: () => true,
      at: (member, state) => own(state[member], key),
      first: own(started.values, key),
      path: () => [key],
      errorsIn: (state) => errorsAt(state, key),
      tag: (error, path) => ({ ...error, path }),
      next: written,
      open: () => form.get() !== committed,
      set(change, options, path) {
        // One transaction, so nobody sees the errors of the other fields gone.
        form.run(() => {
          const before = userErrorsAt(form.get(), key);
          root.setValue(change, { ...options, replace: true });
          // An edit clears the user errors of the whole fieldset. Those of the fields it left alone come
          // back. It counts as one of each fieldset around the field too.
          const kept = userErrorsAt(form.get(), key);
          root.setErrors(
            // An error's path starts with the fieldset's own key, and may end before `path` does.
            before.filter((error) => kept.includes(error) || path.some((segment, index) => String(pathOf(error)[index + 1] ?? segment) !== segment)),
            true,
          );
        });
      },
    };
    return { ...root, ...members(node, scope, form) };
  });
};

/** What `fieldset()` puts on a group. */
export const nesting: Nesting = { members, fields };
