import { type DefaultValues, type FieldErrors, type FieldValues, get, useForm, type UseFormReturn } from "react-hook-form";
import type { GenericSchema } from "valibot";
import { valibotResolver } from "./valibotResolver";

/**
 * Focuses the first invalid control on the page. React Hook Form goes by the order in which fields registered,
 * which differs once a form is split into components or shows a field later.
 */
function focusFirstError(errors: FieldErrors, form: unknown) {
  if (!(form instanceof HTMLFormElement)) return;
  const controls = form.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>("[name]");
  [...controls].find(({ name }) => get(errors, name))?.focus();
}

/** `useForm` with a schema, plus a `submit` that shows a form error when the request throws. */
export function useAppForm<Values extends FieldValues, Data>(
  schema: GenericSchema<Values, Data>,
  defaultValues: DefaultValues<Values>,
) {
  const form = useForm({ resolver: valibotResolver(schema), defaultValues, shouldFocusError: false });
  const submit = (save: (data: Data) => Promise<void>) =>
    form.handleSubmit(
      async (data) => {
        try {
          await save(data);
        } catch {
          form.setError("root", { type: "server", message: "Something went wrong. Try again." });
        }
      },
      (errors, event) => focusFirstError(errors, event?.target),
    );
  return { ...form, submit };
}

/**
 * Makes the server's response the saved record, which Reset goes back to. Fields edited since `sent`, a copy of
 * the values from before the request, keep their edits.
 */
export function rebase<Values extends FieldValues>(
  { reset, resetDefaultValues }: Pick<UseFormReturn<Values>, "reset" | "resetDefaultValues">,
  sent: Values,
  saved: Values,
) {
  // Only what changed during the request is dirty against `sent`.
  resetDefaultValues(sent);
  reset(saved, { keepDirtyValues: true });
  // `reset` leaves `isDirty` off even when it keeps an edit. This compares the values with the saved ones.
  resetDefaultValues(saved);
}
