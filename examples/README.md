# Forms 0.3 examples

Choose a framework and open a folder. Start with `example.tsx`, which exports `Example`. Each folder contains its own helpers and sample data. Copy the whole folder into a project with the corresponding dependencies. There is no app shell or shared example code.

## Examples

Start with reactive login ([React](./react/login/), [Solid](./solid/login/)), then try account settings ([React](./react/account-settings/), [Solid](./solid/account-settings/)) and the machine editor ([React](./react/machine-editor/), [Solid](./solid/machine-editor/)).

<!-- bundle:start -->
| Example | Minified | Gzip | Brotli |
| --- | ---: | ---: | ---: |
| [react/account-settings](./react/account-settings/) | 30,380 B | 11,737 B | 10,693 B |
| [react/checkout](./react/checkout/) | 29,501 B | 11,275 B | 10,332 B |
| [react/draft-editor](./react/draft-editor/) | 28,227 B | 10,935 B | 9,955 B |
| [react/edit-profile](./react/edit-profile/) | 24,756 B | 9,763 B | 8,889 B |
| [react/filters](./react/filters/) | 2,803 B | 1,237 B | 1,094 B |
| [react/login](./react/login/) | 26,618 B | 10,407 B | 9,478 B |
| [react/machine-editor](./react/machine-editor/) | 48,782 B | 18,457 B | 16,822 B |
| [react/onboarding](./react/onboarding/) | 27,333 B | 10,519 B | 9,608 B |
| [react/registration](./react/registration/) | 29,951 B | 11,580 B | 10,558 B |
| [react/search](./react/search/) | 1,681 B | 871 B | 750 B |
| [react/team-management](./react/team-management/) | 33,494 B | 13,006 B | 11,902 B |
| [solid/account-settings](./solid/account-settings/) | 30,571 B | 11,870 B | 10,792 B |
| [solid/checkout](./solid/checkout/) | 29,964 B | 11,492 B | 10,466 B |
| [solid/draft-editor](./solid/draft-editor/) | 28,114 B | 10,979 B | 9,973 B |
| [solid/edit-profile](./solid/edit-profile/) | 25,025 B | 9,890 B | 8,955 B |
| [solid/filters](./solid/filters/) | 3,374 B | 1,544 B | 1,329 B |
| [solid/login](./solid/login/) | 26,829 B | 10,563 B | 9,574 B |
| [solid/machine-editor](./solid/machine-editor/) | 50,195 B | 19,072 B | 17,299 B |
| [solid/onboarding](./solid/onboarding/) | 27,713 B | 10,779 B | 9,796 B |
| [solid/registration](./solid/registration/) | 30,297 B | 11,803 B | 10,741 B |
| [solid/search](./solid/search/) | 1,994 B | 1,060 B | 904 B |
| [solid/team-management](./solid/team-management/) | 33,947 B | 13,301 B | 12,120 B |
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
