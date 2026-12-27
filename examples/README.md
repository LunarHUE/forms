# Forms 0.3 examples

Choose a framework and open a folder. Start with `example.tsx`, which exports `Example`. Each folder contains its own helpers and sample data. Copy the whole folder into a project with the corresponding dependencies. There is no app shell or shared example code.

## Examples

Start with reactive login ([React](./react/login/), [Solid](./solid/login/)), then try account settings ([React](./react/account-settings/), [Solid](./solid/account-settings/)) and the machine editor ([React](./react/machine-editor/), [Solid](./solid/machine-editor/)).

<!-- bundle:start -->
| Example | Minified | Gzip | Brotli |
| --- | ---: | ---: | ---: |
| [react/account-settings](./react/account-settings/) | 30,457 B | 11,794 B | 10,731 B |
| [react/checkout](./react/checkout/) | 29,428 B | 11,267 B | 10,331 B |
| [react/draft-editor](./react/draft-editor/) | 28,193 B | 10,939 B | 9,970 B |
| [react/edit-profile](./react/edit-profile/) | 24,729 B | 9,777 B | 8,892 B |
| [react/filters](./react/filters/) | 2,865 B | 1,258 B | 1,105 B |
| [react/login](./react/login/) | 26,615 B | 10,413 B | 9,497 B |
| [react/machine-editor](./react/machine-editor/) | 48,744 B | 18,469 B | 16,823 B |
| [react/onboarding](./react/onboarding/) | 27,334 B | 10,529 B | 9,623 B |
| [react/registration](./react/registration/) | 29,956 B | 11,596 B | 10,576 B |
| [react/search](./react/search/) | 1,681 B | 871 B | 750 B |
| [react/team-management](./react/team-management/) | 33,487 B | 13,022 B | 11,917 B |
| [solid/account-settings](./solid/account-settings/) | 30,669 B | 11,923 B | 10,830 B |
| [solid/checkout](./solid/checkout/) | 29,913 B | 11,493 B | 10,449 B |
| [solid/draft-editor](./solid/draft-editor/) | 28,106 B | 10,991 B | 9,986 B |
| [solid/edit-profile](./solid/edit-profile/) | 25,025 B | 9,917 B | 8,972 B |
| [solid/filters](./solid/filters/) | 3,436 B | 1,564 B | 1,345 B |
| [solid/login](./solid/login/) | 26,826 B | 10,564 B | 9,592 B |
| [solid/machine-editor](./solid/machine-editor/) | 50,183 B | 19,086 B | 17,309 B |
| [solid/onboarding](./solid/onboarding/) | 27,715 B | 10,783 B | 9,814 B |
| [solid/registration](./solid/registration/) | 30,330 B | 11,822 B | 10,766 B |
| [solid/search](./solid/search/) | 1,994 B | 1,060 B | 904 B |
| [solid/team-management](./solid/team-management/) | 33,940 B | 13,307 B | 12,127 B |
<!-- bundle:end -->

Each number covers one production build of the entire example, including its markup, application logic, local helpers and Forms code. React and React DOM or Solid and its web runtime are external. Other dependencies are included. These are independent builds, so adding their sizes would count shared code more than once.

## Recipes

Short, independent files answer one question each. They are type-checked but have no bundle reports.

- [Core](./recipes/core/) covers validation, schemas, persistence and custom features.
- [Native](./recipes/native/) covers FormData, query strings, files and custom readers.
- [React](./recipes/react/) and [Solid](./recipes/solid/) cover field props, masking, context, subscriptions, UI extensions and external stores.

### Text masks

Each recipe uses `textProps` and keeps the editable value as text.

| Try this | React | Solid |
| --- | --- | --- |
| Paste `save 20` and submit `SAVE20` without a validator | [Coupon](./recipes/react/mask-coupon.tsx) | [Coupon](./recipes/solid/mask-coupon.tsx) |
| Type `021391234` to get `02139-1234`, then submit a partial ZIP+4 to see the error | [ZIP code](./recipes/react/mask-zip.tsx) | [ZIP code](./recipes/solid/mask-zip.tsx) |
| Type `-1,5`, tab away to see `-1.50`, and submit the number `-1.5` | [Decimal](./recipes/react/masking.tsx) | [Decimal](./recipes/solid/masking.tsx) |

## Refresh the measurements

From the repository root, run `bun run build` followed by `bun run examples:size` using the repository's Node version. The script builds each module against the compiled packages and updates only the marked sections of the READMEs. To build without editing files, use `bun run examples:size --check`. Measurements are informational and have no size limits.
