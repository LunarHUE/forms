import {
  createForm,
  createSelection,
  define,
  field,
  fieldset,
  fieldTiming,
  FormProvider,
  handleSubmit,
  pipe,
  type StateHandle,
  submitWhen,
  useFormContext,
  validate,
  validateWhen,
  withFields,
  withTimedValidation,
  withUI,
} from "@lunarhue/forms-solid";
import { Show } from "solid-js";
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

function AddressFields(props: { readonly address: AddressHandle; readonly section: "shipping" | "billing" }) {
  const form = useFormContext();
  return (
    <>
      <form.Field field={props.address.field("recipient")}>
        {(control) => <TextField field={control} label="Full name" autocomplete={`${props.section} name`} />}
      </form.Field>
      <form.Field field={props.address.field("street")}>
        {(control) => <TextField field={control} label="Street address" autocomplete={`${props.section} street-address`} />}
      </form.Field>
      <form.Field field={props.address.field("city")}>
        {(control) => <TextField field={control} label="City" autocomplete={`${props.section} address-level2`} />}
      </form.Field>
      <form.Field field={props.address.field("postalCode")}>
        {(control) => <TextField field={control} label="Postal code" autocomplete={`${props.section} postal-code`} />}
      </form.Field>
    </>
  );
}

export function Example() {
  const form = createForm(checkout);
  const separateBilling = createSelection(form, ({ values }) => values.billing.separate);
  const hasErrors = createSelection(form, (state) => Object.keys(state.errors).length > 0);
  const gift = createSelection(form, ({ values }) => values.gift);
  const billing = form.field("billing");
  const order = () => {
    const submission = form.status();
    return submission.status === "succeeded" ? submission.result : undefined;
  };

  return (
    <FormProvider form={form}>
      <form novalidate onSubmit={handleSubmit(form)}>
        <h2>Checkout</h2>
        <fieldset>
          <legend>Shipping address</legend>
          <AddressFields address={form.field("shipping")} section="shipping" />
        </fieldset>
        <fieldset>
          <legend>Billing address</legend>
          <form.Checkbox field={billing.field("separate")} label="Use a different billing address" />
          <Show when={separateBilling()}>
            <AddressFields address={billing} section="billing" />
          </Show>
        </fieldset>
        <fieldset>
          <legend>Gift options</legend>
          <form.Checkbox name="gift" label="This is a gift" />
          <Show when={gift()}>
            <form.TextField name="giftMessage" label="Gift message" autocomplete="off" />
          </Show>
        </fieldset>
        <button type="submit" disabled={form.status().status === "submitting"}>
          Place order
        </button>
        <div role="status">
          {form.status().status === "invalid" && hasErrors() && <p>Check the highlighted fields before placing your order.</p>}
          <Show when={order()}>
            <p>Order placed.</p>
            <pre>{order()}</pre>
          </Show>
        </div>
      </form>
    </FormProvider>
  );
}
