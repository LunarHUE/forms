import type { PageId } from "../../../../../comparisons/business-app/app/navigation";

export type ScreenId = PageId;

/** The app's screens, titled as the app titles them and in its own order. */
export const SCREENS = [
  { id: "login", title: "Sign in" },
  { id: "account", title: "Your account" },
  { id: "create-customer", title: "New customer" },
  { id: "edit-customer", title: "Edit customer" },
  { id: "product", title: "New product" },
  { id: "invoice", title: "New invoice" },
  { id: "quote", title: "New quote" },
  { id: "company", title: "Company settings" },
] as const satisfies readonly { id: ScreenId; title: string }[];

export const LIBRARIES = [
  { id: "lunarhue", name: "LunarHUE Forms" },
  { id: "tanstack", name: "TanStack Form" },
  { id: "rhf", name: "React Hook Form" },
] as const;
export type LibraryId = (typeof LIBRARIES)[number]["id"];

/**
 * The files behind one screen, relative to `implementations/{library}`. The
 * screen's own file is first, then the modules it imports, nearest first.
 */
export type ScreenFiles = readonly [string, ...string[]];
export type SourceIndex = Readonly<Record<LibraryId, Readonly<Record<ScreenId, ScreenFiles>>>>;

/** A file's highlighted source, from `pages/comparisons/business-app/source`. */
export const sourceUrl = (library: LibraryId, file: string) =>
  `/comparisons/business-app/source/${library}/${file}.json`;

/** The screen in the app's URL hash, such as `#/edit-customer/cus_2`. Undefined on the overview. */
export function screenFromHash(hash: string): ScreenId | undefined {
  const id = hash.replace(/^#\/?/, "").split("/")[0];
  return SCREENS.find((screen) => screen.id === id)?.id;
}
