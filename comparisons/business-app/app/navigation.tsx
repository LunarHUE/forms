import { useSyncExternalStore } from "react";

export type PageId =
  | "login"
  | "account"
  | "create-customer"
  | "edit-customer"
  | "product"
  | "invoice"
  | "quote"
  | "company";

export interface PageInfo {
  readonly id: PageId;
  readonly group: "Sales" | "Records" | "Settings" | undefined;
  readonly title: string;
  readonly description: string;
}

/** Every page, in the order the comparison adds them. */
export const PAGES: readonly PageInfo[] = [
  { id: "login", group: undefined, title: "Sign in", description: "Use your work email to open the books." },
  { id: "account", group: "Settings", title: "Your account", description: "Your name, contact details and email preferences." },
  { id: "create-customer", group: "Records", title: "New customer", description: "Who you bill, where they are and when they pay." },
  { id: "edit-customer", group: "Records", title: "Edit customer", description: "Changes apply to new invoices and quotes only." },
  { id: "product", group: "Records", title: "New product", description: "Products fill in the lines of an invoice or quote." },
  { id: "invoice", group: "Sales", title: "New invoice", description: "Bill a customer for goods or work." },
  { id: "quote", group: "Sales", title: "New quote", description: "Offer a price that holds until a date you choose." },
  { id: "company", group: "Settings", title: "Company settings", description: "The details printed on every invoice and quote." },
];

export interface Route {
  /** Undefined is the overview. */
  readonly page: PageInfo | undefined;
  /** What follows the page, such as the customer in `#/edit-customer/cus_2`. */
  readonly param: string | undefined;
}

export const hrefFor = (page?: PageId, param?: string) => "#/" + [page, param].filter(Boolean).join("/");

/** Goes to a page, or to the overview without one. */
export function navigate(page?: PageId, param?: string) {
  window.location.hash = hrefFor(page, param);
}

function subscribe(listener: () => void) {
  window.addEventListener("hashchange", listener);
  return () => window.removeEventListener("hashchange", listener);
}

export function useRoute(): Route {
  const hash = useSyncExternalStore(subscribe, () => window.location.hash);
  const [id, param] = hash.replace(/^#\/?/, "").split("/");
  return { page: PAGES.find((page) => page.id === id), param };
}
