import { expectTypeOf, it } from "vitest";
import type { FormError } from "../../errors.js";
import type { FormState } from "../../internal/form-state.js";
import { createSubmissionEngine, type Settlement } from "../engine.js";
import { placeErrors, type ErrorPlacement, type SubmittedErrors } from "../place.js";

interface Values {
  email: string;
  tags: string[];
  nickname?: string;
}
interface ApiError {
  readonly code: number;
}

declare const form: FormState<Values, ApiError>;
declare const input: Values;

it("takes the form's field names and error type", () => {
  const placed = placeErrors(form, input, { email: { code: 409 }, tags: [{ code: 1 }, { code: 2 }], nickname: undefined });
  expectTypeOf(placed).toEqualTypeOf<ErrorPlacement<Values, ApiError>>();
  placeErrors(form, form.get().values, {});
  // @ts-expect-error The form has no such field.
  placeErrors(form, input, { emial: { code: 409 } });
  // @ts-expect-error The form's errors have a code and no message.
  placeErrors(form, input, { email: { message: "Taken" } });
  // @ts-expect-error The input is the form's, before any transform.
  placeErrors(form, { email: 1, tags: [] }, {});
});

it("takes names that only the server knows", () => {
  expectTypeOf<Record<string, ApiError>>().toExtend<SubmittedErrors<Values, ApiError>>();
});

it("defaults to `FormError`", () => {
  expectTypeOf<SubmittedErrors<{ a: number }>>().toEqualTypeOf<{ readonly a?: FormError | readonly FormError[] | undefined }>();
});

it("reports a known name only for a changed field", () => {
  const { applied, unapplied } = placeErrors(form, input, {});
  expectTypeOf(applied).toEqualTypeOf<readonly ("email" | "tags" | "nickname")[]>();
  for (const entry of unapplied) {
    expectTypeOf(entry.errors).toEqualTypeOf<readonly ApiError[]>();
    if (entry.reason === "changed") expectTypeOf(entry.name).toEqualTypeOf<"email" | "tags" | "nickname">();
    else expectTypeOf(entry.name).toEqualTypeOf<string>();
  }
});

it("types `reject` through the engine", () => {
  const engine = createSubmissionEngine({
    publish() {},
    prepare: (_signal, _intent: undefined) => ({ input, output: input.tags.length }),
    place: (submitted: Values, errors: SubmittedErrors<Values, ApiError>) => placeErrors(form, submitted, errors),
    execute(count, context) {
      expectTypeOf(count).toEqualTypeOf<number>();
      expectTypeOf(context.reject({ email: { code: 409 } })).toEqualTypeOf<ErrorPlacement<Values, ApiError> | undefined>();
      // @ts-expect-error The form has no such field.
      context.reject({ emial: { code: 409 } });
      return "saved";
    },
  });
  expectTypeOf<typeof engine.submit>().returns.resolves.toEqualTypeOf<Settlement<undefined, string>>();
});
