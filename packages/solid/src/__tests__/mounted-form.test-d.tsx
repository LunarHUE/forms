import { expectTypeOf, test } from "vitest";
import {
  type AnyMountedForm,
  createForm,
  define,
  type DefinedForm,
  each,
  field,
  fieldset,
  fieldTiming,
  type FormOf,
  FormProvider,
  type MountableDefinition,
  pipe,
  type PropsOf,
  type ResolveArgs,
  type Settlement,
  useFormContext,
  withFields,
  withHistory,
  withIntent,
  withRowErrors,
  withRows,
  withSubmission,
  withTimedValidation,
  withUI,
  withValidation,
} from "../index.js";

interface Args {
  readonly action: "save" | "publish";
}

const nested = { name: field(""), address: fieldset({ city: field(""), floor: field(1) }) };
const listed = { ...nested, people: each({ id: field(""), name: field("") }) };
const onSubmit = async () => 3;
const timing = withTimedValidation(fieldTiming());

const plain = define({ defaultValues: { name: "" }, onSubmit });
const withProps = define((props: { id: number }) => ({ defaultValues: { name: "" }, onSubmit: () => props.id }));
const grouped = pipe(define, withFields)({ fields: nested, onSubmit });
const checkedRows = pipe(define, withFields, withRows, withValidation)({ fields: listed, onSubmit });
const timed = pipe(define, withFields, timing)({ fields: nested, onSubmit });
const timedRows = pipe(define, withFields, withRows, timing)({ fields: listed, onSubmit });
const intent = pipe(define, withIntent<Args>())({ defaultValues: { name: "" }, onSubmit });
const defaulted = pipe(define, withFields, withSubmission<Args>())({ fields: nested, submitDefaults: { action: "save" }, onSubmit });
const timedIntent = pipe(define, withFields, withRows, timing, withSubmission<Args>(), withRowErrors)({ fields: listed, onSubmit });
const featured = withHistory()(timedIntent);
const Status = (props: { readonly form: Pick<AnyMountedForm, "status" | "reset">; readonly label: string }) => <b>{props.label}</b>;
const styled = pipe(featured, withUI({ components: { Status } }));

declare const forms: {
  readonly plain: FormOf<typeof plain>;
  readonly withProps: FormOf<typeof withProps>;
  readonly grouped: FormOf<typeof grouped>;
  readonly checkedRows: FormOf<typeof checkedRows>;
  readonly timed: FormOf<typeof timed>;
  readonly timedRows: FormOf<typeof timedRows>;
  readonly intent: FormOf<typeof intent>;
  readonly defaulted: FormOf<typeof defaulted>;
  readonly timedIntent: FormOf<typeof timedIntent>;
  readonly featured: FormOf<typeof featured>;
  readonly styled: FormOf<typeof styled>;
};

function useMounted() {
  const mounted: typeof forms = {
    plain: createForm(plain),
    withProps: createForm(withProps, { id: 1 }),
    grouped: createForm(grouped),
    checkedRows: createForm(checkedRows),
    timed: createForm(timed),
    timedRows: createForm(timedRows),
    intent: createForm(intent),
    defaulted: createForm(defaulted),
    timedIntent: createForm(timedIntent),
    featured: createForm(featured),
    styled: createForm(styled),
  };
  const any: Readonly<Record<keyof typeof forms, AnyMountedForm>> = {
    plain: createForm(plain),
    withProps: createForm(withProps, { id: 1 }),
    grouped: createForm(grouped),
    checkedRows: createForm(checkedRows),
    timed: createForm(timed),
    timedRows: createForm(timedRows),
    intent: createForm(intent),
    defaulted: createForm(defaulted),
    timedIntent: createForm(timedIntent),
    featured: createForm(featured),
    styled: createForm(styled),
  };
  return [mounted, any];
}

test("every form fits AnyMountedForm, and FormOf is what mounting returns", () => {
  // `FormOf` is never for a form that doesn't fit, and never would fit anything.
  type Missing = { [K in keyof typeof forms]: [(typeof forms)[K]] extends [never] ? K : never }[keyof typeof forms];
  expectTypeOf<Missing>().toEqualTypeOf<never>();
  expectTypeOf(useMounted).toBeFunction();
  expectTypeOf<FormOf<MountableDefinition>>().toEqualTypeOf<AnyMountedForm>();
});

function useKnown() {
  const form = useFormContext(styled);
  expectTypeOf(form).toEqualTypeOf(forms.styled);
  form.history.undo();
  form.field("address").field("city").handleBlur();
  form.field("address").field("floor").setValue(2);
  expectTypeOf(form.submit).parameters.toEqualTypeOf<[args: Args]>();
  form.reset({ values: { name: "", address: { city: "", floor: 1 }, people: [] } });
  void (<form.Status label="Saved" />);
  // @ts-expect-error there is no such field
  form.field("email");
  // @ts-expect-error the intent is required
  void form.submit();
  // @ts-expect-error these aren't the form's values
  form.reset({ values: { name: "" } });
  // @ts-expect-error the history belongs to another definition
  void useFormContext(timedIntent).history;
}

test("a form of its definition keeps its own types", () => {
  expectTypeOf(useKnown).toBeFunction();
});

function useUnknown() {
  const form = useFormContext();
  expectTypeOf(form).toEqualTypeOf<AnyMountedForm>();
  expectTypeOf(form.status().status).toEqualTypeOf<"idle" | "submitting" | "invalid" | "cancelled" | "rejected" | "failed" | "succeeded">();
  expectTypeOf(form.field("name").get().value).toEqualTypeOf<unknown>();
  form.reset();
  form.reset({ to: "initial" });
  void (<form.Field name="name">{(view) => <b>{String(view.value)}</b>}</form.Field>);
  void (<form.Field field={forms.timed.field("address").field("city")}>{(view) => <b>{view.value.toUpperCase()}</b>}</form.Field>);
  // @ts-expect-error the form may need an intent
  void form.submit();
  // @ts-expect-error nothing says that these are the form's values
  form.reset({ values: { name: "" } });
  // @ts-expect-error nor that this is the field's
  form.field("name").setValue("Ada");
  // @ts-expect-error nor that the form has a history
  void form.history;
}

test("a form that isn't known has only what every form can do", () => {
  expectTypeOf(useUnknown).toBeFunction();
});

const publish = (form: AnyMountedForm<[Args]>) => form.submit({ action: "publish" });
const save = (form: Pick<AnyMountedForm<[]>, "submit">) => form.submit();

function useSubmits() {
  void save(forms.plain);
  void save(forms.timedRows);
  void save(forms.defaulted);
  // @ts-expect-error the intent is required
  void save(forms.intent);
  // @ts-expect-error the intent is required
  void save(forms.styled);
  void publish(forms.styled);
  void publish(forms.defaulted);
}

test("AnyMountedForm<[]> can be submitted, and refuses a form that needs an intent", () => {
  expectTypeOf(useSubmits).toBeFunction();
});

function useGeneric<D extends MountableDefinition>(definition: D, ...props: ResolveArgs<PropsOf<D>>): FormOf<D> {
  const form = createForm(definition, ...props);
  form.reset();
  void form.status().status;
  void (<FormProvider form={form}><b /></FormProvider>);
  // @ts-expect-error the form may need an intent
  void form.submit();
  return form;
}

/** Any form of `D`, from the closest provider. */
function useClosest<D extends MountableDefinition>(definition: D): FormOf<D> {
  const form = useFormContext(definition);
  const any: AnyMountedForm = form;
  any.reset();
  return form;
}

function useBoth() {
  expectTypeOf(useGeneric(plain)).toEqualTypeOf(forms.plain);
  expectTypeOf(useGeneric(withProps, { id: 1 })).toEqualTypeOf(forms.withProps);
  expectTypeOf(useGeneric(styled)).toEqualTypeOf(forms.styled);
  expectTypeOf(useClosest(timedIntent)).toEqualTypeOf(forms.timedIntent);
  // @ts-expect-error props are required
  useGeneric(withProps);
  // @ts-expect-error id is a number
  useGeneric(withProps, { id: "1" });
}

test("a generic function mounts and finds a form, whose caller gets its own types", () => {
  expectTypeOf(useBoth).toBeFunction();
});

const Undo = (props: { readonly form: { readonly history: { undo(): void } }; readonly label: string }) => <b>{props.label}</b>;
const undoUI = withUI({ components: { Undo } });
const lacking = undoUI(grouped);
const undoable = withHistory()(lacking);

// The parameters are what this tests.
/* oxlint-disable typescript/no-unnecessary-type-parameters */
function useConstrained<D extends typeof grouped, S extends typeof styled, U extends typeof undoable, P extends typeof withProps>(d: D, s: S, u: U, p: P) {
  const form = createForm(d);
  form.field("name").setValue("Ada");
  form.field("address").field("floor").setValue(2);
  void (<form.Field name="name">{(view) => <b>{view.value.toUpperCase()}</b>}</form.Field>);
  // @ts-expect-error there is no such field
  form.field("email");
  const known = createForm(s);
  known.history.undo();
  void (<known.Status label="Saved" />);
  void (<UndoTag form={createForm(u)} />);
  expectTypeOf(createForm(p, { id: 1 }).field("name").get().value).toEqualTypeOf<string>();
  // @ts-expect-error props are required
  createForm(p);
  return form.field("name");
}

const UndoTag = (props: { readonly form: FormOf<typeof undoable> }) => <props.form.Undo label="Undo" />;

function useDefined<D extends DefinedForm<{ name: string }, { name: string }, undefined, number>>(definition: D) {
  return createForm(definition).field("name");
}

/* oxlint-enable typescript/no-unnecessary-type-parameters */

function useConstrainedContext<D extends typeof timedIntent>(definition: D) {
  const form = useFormContext(definition);
  form.field("address").field("city").handleBlur();
  void form.submit({ action: "save" });
  // @ts-expect-error there is no such field
  form.field("email");
  // @ts-expect-error the intent is required
  void form.submit();
  return form;
}

function useConstraints() {
  expectTypeOf(useConstrained(grouped, styled, undoable, withProps).get().value).toEqualTypeOf<string>();
  expectTypeOf(useDefined(define({ defaultValues: { name: "" }, onSubmit: () => 1 })).get().value).toEqualTypeOf<string>();
  expectTypeOf(useConstrainedContext(timedIntent)).toEqualTypeOf(forms.timedIntent);
}

test("a type parameter with a known constraint mounts with the constraint's types", () => {
  expectTypeOf(useConstraints).toBeFunction();
});

function useUnions(first: boolean, either: typeof grouped | typeof lacking) {
  const fits = createForm(first ? grouped : undoable);
  fits.field("name").setValue("Ada");
  // @ts-expect-error Undo needs a history
  createForm(lacking);
  // @ts-expect-error one of the two has no history
  createForm(first ? lacking : undoable);
  // @ts-expect-error in either order
  createForm(first ? undoable : lacking);
  // @ts-expect-error also beside one without components
  createForm(either);
}

test("a union of definitions mounts when each of them has what its own components need", () => {
  expectTypeOf(useUnions).toBeFunction();
});

type SubmittableForm<Result> = Pick<AnyMountedForm<[], Result>, "submit" | "status">;
declare function inferSaved<R>(form: SubmittableForm<R>): R;
declare const erased: AnyMountedForm;

test("a submit wrapper infers the result and requires an empty call", () => {
  expectTypeOf(inferSaved(forms.plain)).toEqualTypeOf<number>();
  expectTypeOf(inferSaved(forms.defaulted)).toEqualTypeOf<number>();
  expectTypeOf(inferSaved(forms.checkedRows)).toEqualTypeOf<number>();
  // @ts-expect-error This form needs an intent.
  inferSaved(forms.intent);
  // @ts-expect-error Bound UI does not supply the intent.
  inferSaved(forms.styled);
  // @ts-expect-error The erased call may require an intent.
  inferSaved(erased);
});

function readSubmission(form: SubmittableForm<number>) {
  const status = form.status();
  if (status.status === "succeeded") expectTypeOf(status.result).toEqualTypeOf<number>();
  if (status.status === "failed") expectTypeOf(status.error).toEqualTypeOf<unknown>();
  if (status.status === "rejected") {
    // @ts-expect-error A rejection carries no success result.
    void status.result;
  }
  if (status.status === "invalid") expectTypeOf(status.reason).toEqualTypeOf<"validation">();
  // @ts-expect-error The wrapper only submits without an intent.
  void form.submit({ action: "save" });
  return form.submit();
}

test("the wrapper keeps the result type in status and settlement", () => {
  expectTypeOf(readSubmission).returns.toEqualTypeOf<Promise<Settlement<unknown, number>>>();
});

// oxlint-disable-next-line typescript/no-unnecessary-type-arguments -- the explicit form is what this checks
declare const never: AnyMountedForm<never>;
declare const neverSaved: AnyMountedForm<never, number>;

function useErased() {
  // @ts-expect-error The erased call may require an intent.
  void erased.submit();
  // @ts-expect-error Naming never is the same as leaving it out.
  void never.submit();
  // @ts-expect-error No intent is known to fit.
  void never.submit({ action: "save" });
  // @ts-expect-error A form whose call is erased can't be submitted without one.
  void save(erased);
  // @ts-expect-error nor when never is named
  void save(never);
  // @ts-expect-error nor when only the result is known
  inferSaved(neverSaved);
  // @ts-expect-error nor as a whole form
  const empty: AnyMountedForm<[]> = never;
  // @ts-expect-error nor with an intent
  const withArgs: AnyMountedForm<[Args]> = never;
  // Forgetting the call is safe.
  const forgotten: AnyMountedForm<never, number> = forms.intent;
  // @ts-expect-error The result is a number.
  const text: AnyMountedForm<never, string> = forms.plain;
  return { empty, withArgs, forgotten, text };
}

test("a form whose call is erased can't be submitted", () => {
  expectTypeOf(useErased).toBeFunction();
  expectTypeOf(erased).toEqualTypeOf(never);
});

/** Passes on whatever the form's `submit` takes. */
const forward = <Call extends readonly unknown[], Result>(form: Pick<AnyMountedForm<Call, Result>, "submit">, ...call: Call) => form.submit(...call);
const forwardWhole = <Call extends readonly unknown[], Result>(form: AnyMountedForm<Call, Result>, ...call: Call) => forward<Call, Result>(form, ...call);

function useForwarded() {
  expectTypeOf(forward(forms.plain)).toEqualTypeOf<Promise<Settlement<unknown, number>>>();
  expectTypeOf(forward(forms.intent, { action: "publish" })).toEqualTypeOf<Promise<Settlement<unknown, number>>>();
  expectTypeOf(forward(forms.defaulted, { action: "publish" })).toEqualTypeOf<Promise<Settlement<unknown, number>>>();
  void forward(forms.defaulted);
  void forwardWhole(forms.plain);
  void forwardWhole(forms.intent, { action: "publish" });
  // @ts-expect-error The intent is required.
  void forward(forms.intent);
  // @ts-expect-error No such action.
  void forward(forms.intent, { action: "delete" });
  // @ts-expect-error The erased call may require an intent.
  void forward(erased);
}

test("a generic function passes on the call of any form", () => {
  expectTypeOf(useForwarded).toBeFunction();
});
