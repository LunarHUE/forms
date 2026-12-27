# Forms 0.3 examples

Choose a framework and open a folder. Start with `example.tsx`, which exports `Example`. Each folder contains its own helpers and sample data. Copy the whole folder into a project with the corresponding dependencies. There is no app shell or shared example code.

## Examples

Start with reactive login ([React](./react/login/), [Solid](./solid/login/)), then try account settings ([React](./react/account-settings/), [Solid](./solid/account-settings/)) and the machine editor ([React](./react/machine-editor/), [Solid](./solid/machine-editor/)).

<!-- bundle:start -->
| Example | Minified | Gzip | Brotli |
| --- | ---: | ---: | ---: |
| [react/account-settings](./react/account-settings/) | 29,696 B | 11,485 B | 10,456 B |
| [react/checkout](./react/checkout/) | 28,290 B | 10,850 B | 9,929 B |
| [react/draft-editor](./react/draft-editor/) | 27,607 B | 10,735 B | 9,773 B |
| [react/edit-profile](./react/edit-profile/) | 24,873 B | 9,796 B | 8,910 B |
| [react/filters](./react/filters/) | 2,803 B | 1,237 B | 1,094 B |
| [react/login](./react/login/) | 25,689 B | 10,067 B | 9,176 B |
| [react/machine-editor](./react/machine-editor/) | 43,695 B | 16,607 B | 15,128 B |
| [react/onboarding](./react/onboarding/) | 26,004 B | 10,057 B | 9,195 B |
| [react/registration](./react/registration/) | 25,480 B | 9,944 B | 9,071 B |
| [react/search](./react/search/) | 1,681 B | 871 B | 750 B |
| [react/team-management](./react/team-management/) | 32,521 B | 12,666 B | 11,599 B |
| [solid/account-settings](./solid/account-settings/) | 29,887 B | 11,611 B | 10,543 B |
| [solid/checkout](./solid/checkout/) | 28,625 B | 11,032 B | 10,055 B |
| [solid/draft-editor](./solid/draft-editor/) | 27,435 B | 10,740 B | 9,749 B |
| [solid/edit-profile](./solid/edit-profile/) | 25,124 B | 9,916 B | 8,989 B |
| [solid/filters](./solid/filters/) | 3,374 B | 1,544 B | 1,329 B |
| [solid/login](./solid/login/) | 25,900 B | 10,217 B | 9,277 B |
| [solid/machine-editor](./solid/machine-editor/) | 44,642 B | 17,073 B | 15,507 B |
| [solid/onboarding](./solid/onboarding/) | 26,278 B | 10,290 B | 9,356 B |
| [solid/registration](./solid/registration/) | 25,722 B | 10,149 B | 9,232 B |
| [solid/search](./solid/search/) | 1,994 B | 1,060 B | 904 B |
| [solid/team-management](./solid/team-management/) | 32,970 B | 12,958 B | 11,801 B |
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
