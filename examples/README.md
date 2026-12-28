# Forms 0.3 examples

Choose a framework and open a folder. Start with `example.tsx`, which exports `Example`. Each folder contains its own helpers and sample data. Copy the whole folder into a project with the corresponding dependencies. There is no app shell or shared example code.

## Examples

Start with reactive login ([React](./react/login/), [Solid](./solid/login/)), then try account settings ([React](./react/account-settings/), [Solid](./solid/account-settings/)) and the machine editor ([React](./react/machine-editor/), [Solid](./solid/machine-editor/)).

<!-- bundle:start -->
| Example | Minified | Gzip | Brotli |
| --- | ---: | ---: | ---: |
| [react/account-settings](./react/account-settings/) | 31,456 B | 12,168 B | 11,100 B |
| [react/checkout](./react/checkout/) | 30,394 B | 11,662 B | 10,677 B |
| [react/draft-editor](./react/draft-editor/) | 28,193 B | 10,939 B | 9,970 B |
| [react/edit-profile](./react/edit-profile/) | 24,729 B | 9,777 B | 8,892 B |
| [react/filters](./react/filters/) | 2,865 B | 1,258 B | 1,105 B |
| [react/login](./react/login/) | 27,614 B | 10,799 B | 9,844 B |
| [react/machine-editor](./react/machine-editor/) | 49,245 B | 18,682 B | 17,028 B |
| [react/onboarding](./react/onboarding/) | 28,333 B | 10,935 B | 9,987 B |
| [react/registration](./react/registration/) | 30,955 B | 11,978 B | 10,933 B |
| [react/search](./react/search/) | 1,681 B | 871 B | 750 B |
| [react/team-management](./react/team-management/) | 34,530 B | 13,429 B | 12,279 B |
| [solid/account-settings](./solid/account-settings/) | 31,634 B | 12,300 B | 11,170 B |
| [solid/checkout](./solid/checkout/) | 30,834 B | 11,861 B | 10,810 B |
| [solid/draft-editor](./solid/draft-editor/) | 28,084 B | 10,979 B | 9,971 B |
| [solid/edit-profile](./solid/edit-profile/) | 24,992 B | 9,909 B | 8,972 B |
| [solid/filters](./solid/filters/) | 3,436 B | 1,564 B | 1,345 B |
| [solid/login](./solid/login/) | 27,780 B | 10,943 B | 9,938 B |
| [solid/machine-editor](./solid/machine-editor/) | 50,619 B | 19,287 B | 17,493 B |
| [solid/onboarding](./solid/onboarding/) | 28,669 B | 11,163 B | 10,177 B |
| [solid/registration](./solid/registration/) | 31,295 B | 12,216 B | 11,121 B |
| [solid/search](./solid/search/) | 1,983 B | 1,052 B | 897 B |
| [solid/team-management](./solid/team-management/) | 34,961 B | 13,713 B | 12,495 B |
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
| Type `100,000.3`, tab away to see `100,000.30`, and submit the number `100000.3` | [Decimal](./recipes/react/masking.tsx) | [Decimal](./recipes/solid/masking.tsx) |

## Refresh the measurements

From the repository root, run `bun run build` followed by `bun run examples:size` using the repository's Node version. The script builds each module against the compiled packages and updates only the marked sections of the READMEs. To build without editing files, use `bun run examples:size --check`. Measurements are informational and have no size limits.
