# Forms 0.3 examples

Choose a framework and open a folder. Start with `example.tsx`, which exports `Example`. Each folder contains its own helpers and sample data. Copy the whole folder into a project with the corresponding dependencies. There is no app shell or shared example code.

## Examples

Start with reactive login ([React](./react/login/), [Solid](./solid/login/)), then try account settings ([React](./react/account-settings/), [Solid](./solid/account-settings/)) and the machine editor ([React](./react/machine-editor/), [Solid](./solid/machine-editor/)).

<!-- bundle:start -->
| Example | Minified | Gzip | Brotli |
| --- | ---: | ---: | ---: |
| [react/account-settings](./react/account-settings/) | 28,847 B | 11,161 B | 10,166 B |
| [react/checkout](./react/checkout/) | 27,418 B | 10,513 B | 9,618 B |
| [react/draft-editor](./react/draft-editor/) | 26,757 B | 10,415 B | 9,472 B |
| [react/edit-profile](./react/edit-profile/) | 24,025 B | 9,474 B | 8,624 B |
| [react/filters](./react/filters/) | 2,803 B | 1,237 B | 1,094 B |
| [react/login](./react/login/) | 24,840 B | 9,741 B | 8,883 B |
| [react/machine-editor](./react/machine-editor/) | 42,823 B | 16,275 B | 14,841 B |
| [react/onboarding](./react/onboarding/) | 25,155 B | 9,731 B | 8,906 B |
| [react/registration](./react/registration/) | 24,631 B | 9,611 B | 8,792 B |
| [react/search](./react/search/) | 1,681 B | 871 B | 750 B |
| [react/team-management](./react/team-management/) | 31,649 B | 12,328 B | 11,285 B |
| [solid/account-settings](./solid/account-settings/) | 29,167 B | 11,335 B | 10,312 B |
| [solid/checkout](./solid/checkout/) | 27,881 B | 10,742 B | 9,795 B |
| [solid/draft-editor](./solid/draft-editor/) | 26,716 B | 10,465 B | 9,502 B |
| [solid/edit-profile](./solid/edit-profile/) | 24,403 B | 9,630 B | 8,736 B |
| [solid/filters](./solid/filters/) | 3,374 B | 1,544 B | 1,329 B |
| [solid/login](./solid/login/) | 25,180 B | 9,942 B | 9,019 B |
| [solid/machine-editor](./solid/machine-editor/) | 43,898 B | 16,803 B | 15,256 B |
| [solid/onboarding](./solid/onboarding/) | 25,558 B | 10,023 B | 9,115 B |
| [solid/registration](./solid/registration/) | 25,002 B | 9,879 B | 8,990 B |
| [solid/search](./solid/search/) | 1,994 B | 1,060 B | 904 B |
| [solid/team-management](./solid/team-management/) | 32,227 B | 12,681 B | 11,544 B |
<!-- bundle:end -->

Each number covers one production build of the entire example, including its markup, application logic, local helpers and Forms code. React and React DOM or Solid and its web runtime are external. Other dependencies are included. These are independent builds, so adding their sizes would count shared code more than once.

## Recipes

Short, independent files answer one question each. They are type-checked but have no bundle reports.

- [Core](./recipes/core/) covers validation, schemas, persistence and custom features.
- [Native](./recipes/native/) covers FormData, query strings, files and custom readers.
- [React](./recipes/react/) and [Solid](./recipes/solid/) cover field props, context, subscriptions, UI extensions and external stores.

## Refresh the measurements

From the repository root, run `bun run build` followed by `bun run examples:size` using the repository's Node version. The script builds each module against the compiled packages and updates only the marked sections of the READMEs. To build without editing files, use `bun run examples:size --check`. Measurements are informational and have no size limits.
