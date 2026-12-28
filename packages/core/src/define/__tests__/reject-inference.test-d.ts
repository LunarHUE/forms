import { describe, expectTypeOf, it } from "vitest";
import type { FormError } from "../../errors.js";
import { each } from "../../fields/each.js";
import { field } from "../../fields/field.js";
import { fieldset } from "../../fields/fieldset.js";
import { schemaField } from "../../fields/schema.js";
import type { StandardSchemaV1 } from "../../standard-schema.js";
import type { Settlement } from "../../submission/engine.js";
import type { ErrorPlacement, RejectReport, SubmittedErrors } from "../../submission/place.js";
import type { RowErrorPlacement, SubmittedRowErrors } from "../../submission/place-rows.js";
import { define } from "../define.js";
import type { OutputOf, ResultOf } from "../definition.js";
import type { RowSubmissionContext } from "../output-submission.js";
import { pipe } from "../pipe.js";
import { withFields } from "../with-fields.js";
import type { FieldsetError } from "../with-output.js";
import { withRowErrors } from "../with-row-errors.js";
import { withRows } from "../with-rows.js";
import { withSchema } from "../with-schema.js";
import { withReject, withSubmission, type SubmissionContext } from "../with-submission.js";
import { withValidation } from "../with-validation.js";
import { mountDefinition } from "../../fixtures/mount.js";
import { merge } from "../merge.js";

interface Values {
  title: string;
  owner: { email: string };
  members: { email: string; address: { city: string } }[];
}
interface ApiError extends FormError {
  readonly code: number;
}

declare const index: number;
declare const flat: SubmissionContext<Values, undefined, undefined>["reject"];
declare const nested: RowSubmissionContext<Values, undefined, undefined>["reject"];
const taken = { message: "Taken" };
declare const coded: ApiError;
/** Stands for a value of a declared type. */
// oxlint-disable-next-line typescript/no-unnecessary-type-parameters
declare function sent<T>(): T;

describe("names that TypeScript knows", () => {
  it("refuses a computed name that no field has", () => {
    const key = "doesNotExist" as const;
    // @ts-expect-error The form has no such field.
    flat({ [key]: taken });
    // @ts-expect-error Nor next to one that it has.
    flat({ title: taken, [key]: taken });
    // @ts-expect-error The same with nested names.
    nested({ title: taken, [key]: taken });
    const title = "title" as const;
    expectTypeOf(flat({ [title]: taken })).toExtend<ErrorPlacement<Values>>();
    expectTypeOf(nested({ [title]: taken })).toExtend<RowErrorPlacement<FieldsetError>>();
  });

  it("refuses a wrong name in a variable", () => {
    const errors = { title: taken, titel: taken };
    // @ts-expect-error The form has no `titel`.
    flat(errors);
    // @ts-expect-error The same with nested names.
    nested(errors);
    const right = { title: taken, members: [taken] };
    expectTypeOf(flat(right)).toExtend<ErrorPlacement<Values>>();
    expectTypeOf(nested(right)).toExtend<RowErrorPlacement<FieldsetError>>();
  });

  it("checks every segment of a nested name", () => {
    const right = { "members.0": taken, "members.0.address.city": taken, "owner.email": [taken] };
    expectTypeOf(nested(right)).toExtend<RowErrorPlacement<FieldsetError>>();
    const email = { "members.0.emial": taken };
    // @ts-expect-error A member has no `emial`.
    nested(email);
    const deep = { title: taken, "members.0.address.ctiy": taken };
    // @ts-expect-error An address has no `ctiy`, even next to a right name.
    nested(deep);
    const array = { "member.0.email": taken };
    // @ts-expect-error The array is named "members".
    nested(array);
    nested(sent<Partial<Record<`members.${number}.email`, FormError>>>());
    // @ts-expect-error The same for a type with any index.
    nested(sent<Partial<Record<`members.${number}.emial`, FormError>>>());
  });

  it("checks a name with a computed index only where it is typed", () => {
    nested({ [`members.${index}.email` as const]: taken });
    // TypeScript makes the key of this object any string, so `reject` can't tell it from a server's.
    expectTypeOf({ [`members.${index}.emial` as const]: taken }).toEqualTypeOf<{ [name: string]: { message: string } }>();
    nested({ [`members.${index}.emial` as const]: taken });
    type Name = keyof SubmittedRowErrors<Values>;
    nested({ [`members.${index}.email` as const satisfies Name]: taken });
    // @ts-expect-error A member has no `emial`.
    nested({ [`members.${index}.emial` as const satisfies Name]: taken });
    // @ts-expect-error The error still needs a message.
    nested({ [`members.${index}.email` as const]: { code: 1 } });
  });

  it("refuses nested names without withRowErrors", () => {
    const owner = { "owner.email": taken };
    // @ts-expect-error Only withRowErrors places it.
    flat(owner);
    expectTypeOf(nested(owner)).toExtend<RowErrorPlacement<FieldsetError>>();
    // @ts-expect-error The same for a type with any index.
    flat(sent<Partial<Record<`members.${number}.email`, FormError>>>());
  });

  it("finds a wrong name in either member of a union", () => {
    const errors = sent<{ title: FormError } | { titel: FormError }>();
    // @ts-expect-error The second one has no field.
    flat(errors);
    expectTypeOf(flat(sent<{ title: FormError } | { owner: FormError }>())).toExtend<ErrorPlacement<Values>>();
  });
});

describe("what a server sends", () => {
  it("takes any names from a record", () => {
    const errors: Record<string, FormError> = {};
    expectTypeOf(flat(errors)).toExtend<ErrorPlacement<Values>>();
    expectTypeOf(nested(errors)).toExtend<RowErrorPlacement<FieldsetError>>();
    flat(sent<Readonly<Record<string, readonly FormError[] | undefined>>>());
    flat(sent<Record<string, FormError> & { title: FormError }>());
    const name: string = "title";
    flat({ [name]: taken });
    nested({ [`members.${name}`]: taken });
    flat(sent<any>());
  });

  it("takes optional names that belong to no field", () => {
    interface Response {
      title?: FormError;
      quota?: FormError;
    }
    interface WithId extends Response {
      requestId?: string;
    }
    expectTypeOf(flat(sent<Response>())).toExtend<ErrorPlacement<Values>>();
    expectTypeOf(nested(sent<Response>())).toExtend<RowErrorPlacement<FieldsetError>>();
    // The report has whatever such a name holds.
    expectTypeOf(nested(sent<WithId>()).unapplied).toEqualTypeOf<RowErrorPlacement<FieldsetError | string>["unapplied"]>();
    nested(sent<Partial<Record<`members.${number}.email` | "quota", FormError>>>());
    // A pattern with a string in it can be any name.
    nested(sent<Record<`members.${number}.${string}`, FormError>>());
    flat(sent<Response | undefined>());
  });

  it("checks an interface's names and errors with nested names", () => {
    interface Extra {
      title: FormError;
      titel: FormError;
    }
    interface Text {
      "members.0.email"?: string;
    }
    expectTypeOf(nested(sent<Pick<Extra, "title">>())).toExtend<RowErrorPlacement<FieldsetError>>();
    // @ts-expect-error The form has no `titel`.
    nested(sent<Extra>());
    // @ts-expect-error An error isn't a string.
    nested(sent<Text>());
    // @ts-expect-error Nor for any index.
    nested(sent<Partial<Record<`members.${number}.email`, string>>>());
    // @ts-expect-error Nor in a record of any names.
    nested(sent<Record<string, { code: number }>>());
  });

  it("takes any name inside unknown and recursive values", () => {
    interface Folder {
      name: string;
      folders: Folder[];
    }
    const reject = sent<RowSubmissionContext<{ extra: unknown; root: Folder }, undefined, undefined>["reject"]>();
    const errors = { "extra.any.name": taken, "root.folders.0.folders.1.name": taken };
    expectTypeOf(reject(errors)).toExtend<RowErrorPlacement<FieldsetError>>();
    reject({ [`root.folders.${index}.folders.${index}.name` as const]: taken });
    const wrong = { "root.nam": taken };
    // @ts-expect-error The first folder's own fields are still checked.
    reject(wrong);
  });
});

type Flat<V> = SubmissionContext<V, undefined, undefined>;
type Nested<V> = RowSubmissionContext<V, undefined, undefined>;

const refuseTitle = <V extends { title: string }>({ reject }: Flat<V>, custom: SubmittedErrors<V, ApiError>) => {
  const own: SubmittedErrors<V> = { title: taken };
  reject(own);
  const plain: SubmittedErrors<V> = custom;
  reject(plain);
  // @ts-expect-error TypeScript can't look a name up while `V` is open.
  reject({ title: taken });
  // @ts-expect-error Nor compare the names of another type.
  reject(custom);
  // @ts-expect-error This one is wrong for most forms.
  reject({ titel: taken });
};

describe("a helper for any form", () => {
  it("passes the form's own errors to reject", () => {
    const refuse = <V extends object>({ reject }: Flat<V>, errors: SubmittedErrors<V> | undefined) => {
      const report: RejectReport<ErrorPlacement<V>> = reject(errors);
      return report;
    };
    const refuseRows = <V extends object>({ reject }: Nested<V>, errors?: SubmittedRowErrors<V>) => reject(errors).unapplied.length;
    expectTypeOf(refuse(sent<Flat<Values>>(), { title: taken })).toEqualTypeOf<RejectReport<ErrorPlacement<Values>>>();
    expectTypeOf(refuseRows(sent<Nested<Values>>(), { "members.0.email": taken })).toEqualTypeOf<number>();
    // @ts-expect-error The caller's names are checked.
    refuse(sent<Flat<Values>>(), { titel: taken });
    // @ts-expect-error So are nested ones.
    refuseRows(sent<Nested<Values>>(), { "members.0.emial": taken });
  });

  it("needs any other errors as the form's own type first", () => {
    expectTypeOf(refuseTitle).toBeFunction();
  });
});

describe("errors about the whole form", () => {
  it("has no name for them", () => {
    // @ts-expect-error A bare error says no field.
    flat(taken);
    // @ts-expect-error The same with nested names.
    nested(taken);
    // @ts-expect-error The root has no name.
    flat({ "": taken });
    // Reject without errors and show the message some other way.
    expectTypeOf(flat()).toExtend<ErrorPlacement<Values>>();
    expectTypeOf(nested()).toExtend<RowErrorPlacement<FieldsetError>>();
  });
});

describe("custom errors", () => {
  it("keeps their type in the report", () => {
    expectTypeOf(flat({ title: coded }).unapplied).toEqualTypeOf<ErrorPlacement<Values, ApiError>["unapplied"]>();
    expectTypeOf(flat({ title: [coded], owner: undefined }).unapplied).toEqualTypeOf<ErrorPlacement<Values, ApiError>["unapplied"]>();
    expectTypeOf(flat(sent<Record<string, ApiError>>()).unapplied).toEqualTypeOf<ErrorPlacement<Values, ApiError>["unapplied"]>();
    expectTypeOf(nested({ "owner.email": coded }).unapplied).toEqualTypeOf<RowErrorPlacement<ApiError>["unapplied"]>();
    for (const { errors } of flat({ title: { message: "Taken", code: 409 } }).unapplied) expectTypeOf(errors[0]?.code).toEqualTypeOf<number | undefined>();
    // Plain errors keep the form's type.
    expectTypeOf(flat({ title: taken }).unapplied).toEqualTypeOf<ErrorPlacement<Values>["unapplied"]>();
    expectTypeOf(flat({}).unapplied).toEqualTypeOf<ErrorPlacement<Values>["unapplied"]>();
    expectTypeOf(flat({ title: taken, owner: coded }).unapplied).toEqualTypeOf<ErrorPlacement<Values, FormError | ApiError>["unapplied"]>();
    // @ts-expect-error A custom error still needs a message.
    flat({ title: { code: 409 } });
  });

  it("leaves them out of the result", () => {
    const login = pipe(define, withReject)({
      defaultValues: { email: "" },
      onSubmit: async ({ email }, { reject }) => (email ? email.length : reject({ email: coded })),
    });
    expectTypeOf<ResultOf<typeof login>>().toEqualTypeOf<number>();
  });
});

describe("in a definition", () => {
  type Save = { action: "draft" } | { action: "schedule"; at: string };
  const date = sent<StandardSchemaV1<string, Date>>();

  it("names the input's fields while the handler gets the output and intent", () => {
    const post = pipe(define, withFields, withRows, withValidation, withSubmission<Save>(), withRowErrors)({
      fields: { due: schemaField(date, ""), owner: fieldset({ email: field("") }), members: each({ due: schemaField(date, "") }) },
      onSubmit: async (values, { input, intent, reject }) => {
        expectTypeOf(values.members[0]?.due).toEqualTypeOf<Date | undefined>();
        expectTypeOf(input.members[0]?.due).toEqualTypeOf<string | undefined>();
        if (intent.action === "schedule") expectTypeOf(intent.at).toEqualTypeOf<string>();
        if (values.members.length > 9) return reject({ [`members.${index}.due` as const]: coded, "owner.email": taken });
        const wrong = { "members.0.deu": taken };
        // @ts-expect-error A row has no `deu`.
        if (values.members.length > 8) return reject(wrong);
        return values.due;
      },
    });
    const { form } = mountDefinition(post);
    expectTypeOf(form.submit({ action: "draft" })).toEqualTypeOf<Promise<Settlement<Save, Date>>>();
  });

  it("refuses a name that only a schema's output has", () => {
    const whole = sent<StandardSchemaV1<{ nights: string }, { count: number }>>();
    const stay = pipe(define, withFields, withValidation, withSchema(), withReject)({
      fields: merge(whole, { nights: field("") }),
      onSubmit: (values, { reject }) => {
        const errors = { nights: taken, count: taken };
        // @ts-expect-error `count` is only in the output.
        if (values.count > 9) return reject(errors);
        if (values.count > 8) return reject({ nights: taken });
        return values.count;
      },
    });
    expectTypeOf<OutputOf<typeof stay>>().toEqualTypeOf<{ count: number }>();
    expectTypeOf<ResultOf<typeof stay>>().toEqualTypeOf<number>();
  });
});
