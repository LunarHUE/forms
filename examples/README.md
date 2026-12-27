# Forms 0.3 examples

Choose a framework and open a folder. Start with `example.tsx`, which exports `Example`. Each folder contains its own helpers and sample data. Copy the whole folder into a project with the corresponding dependencies. There is no app shell or shared example code.

## Examples

Start with reactive login ([React](./react/login/), [Solid](./solid/login/)), then try account settings ([React](./react/account-settings/), [Solid](./solid/account-settings/)) and the machine editor ([React](./react/machine-editor/), [Solid](./solid/machine-editor/)).

<!-- bundle:start -->
| Example | Minified | Gzip | Brotli |
| --- | ---: | ---: | ---: |
| [react/account-settings](./react/account-settings/) | 28,929 B | 11,201 B | 10,225 B |
| [react/checkout](./react/checkout/) | 27,321 B | 10,456 B | 9,559 B |
| [react/draft-editor](./react/draft-editor/) | 26,636 B | 10,343 B | 9,409 B |
| [react/edit-profile](./react/edit-profile/) | 23,924 B | 9,420 B | 8,576 B |
| [react/filters](./react/filters/) | 2,803 B | 1,237 B | 1,094 B |
| [react/login](./react/login/) | 24,749 B | 9,700 B | 8,862 B |
| [react/machine-editor](./react/machine-editor/) | 42,701 B | 16,213 B | 14,770 B |
| [react/onboarding](./react/onboarding/) | 25,235 B | 9,781 B | 8,952 B |
| [react/registration](./react/registration/) | 24,515 B | 9,558 B | 8,716 B |
| [react/search](./react/search/) | 1,681 B | 871 B | 750 B |
| [react/team-management](./react/team-management/) | 30,706 B | 12,075 B | 11,055 B |
| [solid/account-settings](./solid/account-settings/) | 29,253 B | 11,400 B | 10,358 B |
| [solid/checkout](./solid/checkout/) | 27,706 B | 10,686 B | 9,734 B |
| [solid/draft-editor](./solid/draft-editor/) | 26,551 B | 10,426 B | 9,454 B |
| [solid/edit-profile](./solid/edit-profile/) | 24,235 B | 9,572 B | 8,683 B |
| [solid/filters](./solid/filters/) | 3,374 B | 1,544 B | 1,329 B |
| [solid/login](./solid/login/) | 25,005 B | 9,921 B | 8,993 B |
| [solid/machine-editor](./solid/machine-editor/) | 43,733 B | 16,756 B | 15,212 B |
| [solid/onboarding](./solid/onboarding/) | 25,644 B | 10,090 B | 9,163 B |
| [solid/registration](./solid/registration/) | 24,841 B | 9,813 B | 8,934 B |
| [solid/search](./solid/search/) | 1,988 B | 1,050 B | 893 B |
| [solid/team-management](./solid/team-management/) | 31,674 B | 12,514 B | 11,412 B |
<!-- bundle:end -->

Each number covers one production build of the entire example, including its markup, application logic, local helpers and Forms code. React and React DOM or Solid and its web runtime are external. Other dependencies are included. These are independent builds, so adding their sizes would count shared code more than once.

## Recipes

Short, independent files answer one question each. They are type-checked but have no bundle reports.

- [Core](./recipes/core/) covers validation, schemas, persistence and custom features.
- [Native](./recipes/native/) covers FormData, query strings, files and custom readers.
- [React](./recipes/react/) and [Solid](./recipes/solid/) cover field props, context, subscriptions, UI extensions and external stores.

## Refresh the measurements

From the repository root, run `bun run build` followed by `bun run examples:size` using the repository's Node version. The script builds each module against the compiled packages and updates only the marked sections of the READMEs. To build without editing files, use `bun run examples:size --check`. Measurements are informational and have no size limits.
