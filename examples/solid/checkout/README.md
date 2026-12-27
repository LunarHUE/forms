# Checkout in Solid

An order form with a shipping address, an optional billing address and an optional gift message. After you submit, it shows the values that `onSubmit` received.

## Features

- `fieldset` nests the address fields. `addressFields` lists the fields once. Shipping always requires them, and billing adds conditions.
- One `AddressFields` component renders both addresses. It takes a fieldset's handle and uses `useFormContext()` to get the nearest form. Passing handles to `form.Field` lets another form reuse this component without depending on the checkout definition.
- `submitWhen` omits the billing details and gift message when their checkboxes are off. The output still includes `billing.separate`.
- `validateWhen` skips their checks for as long. The form keeps what you typed, so it is still there when you turn the checkbox back on.
- Leaving City checks just that field. Submit checks all active fields, including the billing address when enabled.

## Files

- [example.tsx](example.tsx) has the address declarations, the form definition and the page.
- [fields.tsx](fields.tsx) has the text field and the checkbox.

## Bundle size

<!-- bundle:start -->
| Minified | Gzip | Brotli |
| ---: | ---: | ---: |
| 29,893 B | 11,471 B | 10,432 B |

Production JavaScript for this entire example, excluding Solid and its web runtime.
<!-- bundle:end -->
