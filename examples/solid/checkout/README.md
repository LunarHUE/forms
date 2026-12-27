# Checkout in Solid

An order form with a shipping address, an optional billing address and an optional gift message. After you submit, it shows the values that `onSubmit` received.

## Features

- `fieldset` nests the address fields. Shipping uses the shared declarations as they are, and billing adds conditions to them.
- One `AddressFields` component renders both addresses. It takes a fieldset's handle and reads the form with `useFormContext`.
- `submitWhen` leaves the billing address and the gift message out of the output while their checkbox is off.
- `validateWhen` skips their checks for as long. The form keeps what you typed, so it is still there when you turn the checkbox back on.
- The first submit checks both addresses. After that, an edit in a fieldset checks that fieldset again.

## Files

- [example.tsx](example.tsx) has the address declarations, the form definition and the page.
- [fields.tsx](fields.tsx) has the text field and the checkbox.

## Bundle size

<!-- bundle:start -->
| Minified | Gzip | Brotli |
| ---: | ---: | ---: |
| 28,625 B | 11,032 B | 10,055 B |

Production JavaScript for this entire example, excluding Solid and its web runtime.
<!-- bundle:end -->
