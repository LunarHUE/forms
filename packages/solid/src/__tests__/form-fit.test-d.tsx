import { expectTypeOf, test } from "vitest";
import {
  createForm,
  define,
  each,
  field,
  fieldset,
  fieldTiming,
  type FormOf,
  type MountableDefinition,
  pipe,
  withFields,
  withHistory,
  withRows,
  withTimedValidation,
  withUI,
  withValidation,
} from "../index.js";

const fields = { name: field(""), age: field(36) };
const address = fieldset({ city: field(""), geo: fieldset({ lat: field(0) }) });
const otherAddress = fieldset({ city: field(""), geo: fieldset({ lat: field("") }) });
const defineFields = pipe(define, withFields);
const defineTimed = pipe(define, withFields, withTimedValidation(fieldTiming()));
const plain = defineFields({ fields });
const timed = defineTimed({ fields });
const grouped = defineFields({ fields: { address } });
const timedGroup = defineTimed({ fields: { address } });

type FieldOf<D extends MountableDefinition> = { readonly form: Pick<FormOf<D>, "field"> };
const NeedsPlain = (props: FieldOf<typeof plain>) => props.form.field("name").get().value;
const NeedsTimed = (props: FieldOf<typeof timed>) => props.form.field("name").get().value;
const NeedsGroup = (props: FieldOf<typeof grouped>) => props.form.field("address").field("city").get().value;
const NeedsTimedGroup = (props: FieldOf<typeof timedGroup>) => props.form.field("address").field("city").get().value;
const plainUI = withUI({ components: { NeedsPlain } });
const timedUI = withUI({ components: { NeedsTimed } });
const groupUI = withUI({ components: { NeedsGroup } });
const timedGroupUI = withUI({ components: { NeedsTimedGroup } });

test("a component that needs a form's field fits any form with those fields", () => {
  expectTypeOf(() => {
    createForm(plainUI(plain));
    createForm(plainUI(defineFields({ fields: { ...fields, agree: field(false), address } })));
    createForm(plainUI(pipe(define, withFields, withRows)({ fields: { ...fields, people: each({ id: field("") }) } })));
    createForm(plainUI(pipe(define, withFields, withValidation)({ fields })));
    createForm(plainUI(define({ defaultValues: { name: "", age: 36 } })));
    createForm(plainUI(withHistory()(plain)));
    createForm(plainUI(timed));
    createForm(plainUI(defineTimed({ fields: { ...fields, address } })));
    createForm(timedUI(timed));
    createForm(timedUI(defineTimed({ fields: { ...fields, address } })));
    createForm(groupUI(grouped));
    createForm(groupUI(timedGroup));
    createForm(timedGroupUI(timedGroup));
  }).toBeFunction();
});

test("it doesn't fit a form whose field of that name differs or is missing", () => {
  expectTypeOf(() => {
    // @ts-expect-error the name is a number
    createForm(plainUI(defineFields({ fields: { ...fields, name: field(0) } })));
    // @ts-expect-error nor without `fields`
    createForm(plainUI(define({ defaultValues: { name: 0, age: 36 } })));
    // @ts-expect-error the name takes only two values
    createForm(plainUI(defineFields({ fields: { ...fields, name: field<"a" | "b">("a") } })));
    // @ts-expect-error there is no name
    createForm(plainUI(defineFields({ fields: { age: field(36) } })));
    // @ts-expect-error the name is a number with timed checks too
    createForm(plainUI(defineTimed({ fields: { ...fields, name: field(0) } })));
    // @ts-expect-error and for a component of a timed form
    createForm(timedUI(defineTimed({ fields: { ...fields, name: field(0) } })));
    // @ts-expect-error there is no name with timed checks either
    createForm(timedUI(defineTimed({ fields: { age: field(36) } })));
    // @ts-expect-error a plain form's field has no `handleBlur`
    createForm(timedUI(plain));
  }).toBeFunction();
});

test("it compares the fields inside a group", () => {
  expectTypeOf(() => {
    // @ts-expect-error the latitude is a string
    createForm(groupUI(defineFields({ fields: { address: otherAddress } })));
    // @ts-expect-error the value is the same, but it isn't a group
    createForm(groupUI(defineFields({ fields: { address: field({ city: "", geo: { lat: 0 } }) } })));
    // @ts-expect-error the latitude is a string with timed checks too
    createForm(timedGroupUI(defineTimed({ fields: { address: otherAddress } })));
    // @ts-expect-error a plain group's fields have no `handleBlur`
    createForm(timedGroupUI(grouped));
  }).toBeFunction();
});

test("a form's own field compares the same way outside of a component", () => {
  const other = defineFields({ fields: { ...fields, name: field(0) } });
  const timedOther = defineTimed({ fields: { ...fields, name: field(0) } });
  expectTypeOf<FormOf<typeof other>["field"]>().not.toExtend<FormOf<typeof plain>["field"]>();
  expectTypeOf<FormOf<typeof timedOther>["field"]>().not.toExtend<FormOf<typeof timed>["field"]>();
  expectTypeOf<FormOf<typeof timed>["field"]>().toExtend<FormOf<typeof plain>["field"]>();
});
