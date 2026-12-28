import type { ReactNode } from "react";
import { customers, getCustomer } from "../api/customers";
import type { Customer } from "../models/customer";
import { hrefFor, useRoute } from "../navigation";
import { useStore } from "../store";
import { Load } from "./Load";

/** Lists the customers and loads the one in the URL. Its children mount again for each customer. */
export function WithCustomer({ children }: { readonly children: (customer: Customer) => ReactNode }) {
  const { param } = useRoute();
  const all = useStore(customers);
  const current = all.find(({ id }) => id === param) ?? all[0];
  if (!current) return <p>There are no customers yet.</p>;
  return (
    <>
      <nav className="records" aria-label="Customers">
        {all.map(({ id, details }) => (
          <a key={id} href={hrefFor("edit-customer", id)} aria-current={id === current.id ? "page" : undefined}>
            {details.name}
          </a>
        ))}
      </nav>
      <Load key={current.id} load={() => getCustomer(current.id)}>{children}</Load>
    </>
  );
}
