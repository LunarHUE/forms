import {
  define,
  field,
  fieldset,
  fieldTiming,
  FormProvider,
  handleSubmit,
  pipe,
  type StateHandle,
  submitWhen,
  useForm,
  useFormContext,
  useSelector,
  useSubmitStatus,
  validate,
  validateWhen,
  withFields,
  withTimedValidation,
  withUI,
} from "@lunarhue/forms-react";
import { Checkbox, TextField } from "./fields.js";

const required = validate((value: string) => (value.trim() ? undefined : { message: "Required" }));

const address = {
  recipient: field("", required),
  street: field("", required),
  city: field("", required),
  postalCode: field("", required),
};

// A condition reads the fields beside its own, so `separate` is in the same fieldset as the address it controls.
const isSeparate = (_value: string, { separate }: { separate: boolean }) => separate;
const submitIfSeparate = submitWhen(["separate"], isSeparate);
const validateIfSeparate = validateWhen(["separate"], isSeparate);
const billingField = (key: keyof typeof address) => field(address[key], submitIfSeparate, validateIfSeparate);

const isGift = (_message: string, { gift }: { gift: boolean }) => gift;

const defineForm = pipe(define, withFields, withTimedValidation(fieldTiming()), withUI({ fields: { TextField, Checkbox } }));

const checkout = defineForm({
  fields: {
    shipping: fieldset(address),
    billing: fieldset({
      separate: field(false),
      recipient: billingField("recipient"),
      street: billingField("street"),
      city: billingField("city"),
      postalCode: billingField("postalCode"),
    }),
    gift: field(false),
    giftMessage: field("", required, submitWhen(["gift"], isGift), validateWhen(["gift"], isGift)),
  },
  // Send the order to your server here. The example shows what it would get.
  onSubmit: async (order) => JSON.stringify(order, null, 2),
});

/** Fits the handle of any fieldset with the fields of `address`, whatever else is in it. */
interface AddressHandle {
  readonly field: (key: keyof typeof address) => StateHandle<string>;
}

function AddressFields({ address: group, section }: { readonly address: AddressHandle; readonly section: "shipping" | "billing" }) {
  const form = useFormContext();
  return (
    <>
      <form.Field field={group.field("recipient")}>
        {(control) => <TextField field={control} label="Full name" autoComplete={`${section} name`} />}
      </form.Field>
      <form.Field field={group.field("street")}>
        {(control) => <TextField field={control} label="Street address" autoComplete={`${section} street-address`} />}
      </form.Field>
      <form.Field field={group.field("city")}>
        {(control) => <TextField field={control} label="City" autoComplete={`${section} address-level2`} />}
      </form.Field>
      <form.Field field={group.field("postalCode")}>
        {(control) => <TextField field={control} label="Postal code" autoComplete={`${section} postal-code`} />}
      </form.Field>
    </>
  );
}

export function Example() {
  const form = useForm(checkout);
  const submission = useSubmitStatus(form);
  const separateBilling = useSelector(form, ({ values }) => values.billing.separate);
  const hasErrors = useSelector(form, (state) => Object.keys(state.errors).length > 0);
  const gift = useSelector(form, ({ values }) => values.gift);
  const billing = form.field("billing");

  return (
    <FormProvider form={form}>
      <form noValidate onSubmit={handleSubmit(form)}>
        <h2>Checkout</h2>
        <fieldset>
          <legend>Shipping address</legend>
          <AddressFields address={form.field("shipping")} section="shipping" />
        </fieldset>
        <fieldset>
          <legend>Billing address</legend>
          <form.Checkbox field={billing.field("separate")} label="Use a different billing address" />
          {separateBilling && <AddressFields address={billing} section="billing" />}
        </fieldset>
        <fieldset>
          <legend>Gift options</legend>
          <form.Checkbox name="gift" label="This is a gift" />
          {gift && <form.TextField name="giftMessage" label="Gift message" autoComplete="off" />}
        </fieldset>
        <button type="submit" disabled={submission.status === "submitting"}>
          Place order
        </button>
        <div role="status">
          {submission.status === "invalid" && hasErrors && <p>Check the highlighted fields before placing your order.</p>}
          {submission.status === "succeeded" && (
            <>
              <p>Order placed.</p>
              <pre>{submission.result}</pre>
            </>
          )}
        </div>
      </form>
    </FormProvider>
  );
}
