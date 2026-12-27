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

const isGift = (_message: string, { gift }: { gift: boolean }) => gift;

const defineForm = pipe(define, withFields, withTimedValidation(fieldTiming()), withUI({ fields: { TextField, Checkbox } }));

const checkout = defineForm({
  fields: {
    shipping: fieldset(address),
    billing: fieldset({
      separate: field(false),
      recipient: field(address.recipient, submitIfSeparate, validateIfSeparate),
      street: field(address.street, submitIfSeparate, validateIfSeparate),
      city: field(address.city, submitIfSeparate, validateIfSeparate),
      postalCode: field(address.postalCode, submitIfSeparate, validateIfSeparate),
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
  const form = useFormContext(checkout);
  return (
    <>
      <form.TextField field={props.address.field("recipient")} label="Full name" autocomplete={`${props.section} name`} />
      <form.TextField field={props.address.field("street")} label="Street address" autocomplete={`${props.section} street-address`} />
      <form.TextField field={props.address.field("city")} label="City" autocomplete={`${props.section} address-level2`} />
      <form.TextField field={props.address.field("postalCode")} label="Postal code" autocomplete={`${props.section} postal-code`} />
    </>
  );
}

export function Example() {
  const form = createForm(checkout);
  const separateBilling = createSelection(form, ({ values }) => values.billing.separate);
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
          <Show when={order()}>
            <p>Order placed.</p>
            <pre>{order()}</pre>
          </Show>
        </div>
      </form>
    </FormProvider>
  );
}
