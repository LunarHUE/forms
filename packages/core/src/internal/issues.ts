import type { FormError } from "../errors.js";
import { listAt, putList, type FormErrors, type FormKey, type FormState } from "./form-state.js";

/**
 * Replaces the validation issues of the field at `key`, in one commit. An
 * empty list clears them. The field's user errors stay and follow the issues.
 * For the code that validates, since only it and `reset` clear issues.
 *
 * A function apart from the form state, so a form without validation doesn't
 * ship it.
 */
export function setIssues<V, E = FormError>(form: Pick<FormState<V, E>, "get" | "update">, key: FormKey<V>, next: readonly E[]): void {
  const { errors, issues } = form.get();
  const user = listAt(errors, key).slice(listAt(issues, key).length);
  // The keys and entries stay `V`'s and `E`s, which the type of `putList` doesn't say.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const put = (record: FormErrors<V, E>, list: readonly unknown[]) => putList(record, key, list) as FormErrors<V, E>;
  form.update({ errors: put(errors, [...next, ...user]), issues: put(issues, [...next]) });
}
