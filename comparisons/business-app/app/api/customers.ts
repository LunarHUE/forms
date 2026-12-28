import type { Customer, CustomerValues } from "../models/customer";
import { createStore } from "../store";
import { respond, type Result } from "./respond";

/** The customers that the server has. Forms change it through the functions below. */
export const customers = createStore<readonly Customer[]>([
  {
    id: "cus_1",
    details: {
      name: "Alder Street Bakery",
      contact: "Priya Nair",
      email: "accounts@alderstreet.example",
      terms: "14",
      address: { line1: "48 Alder Street", line2: "", city: "Portland", region: "OR", postcode: "97205", country: "US" },
    },
  },
  {
    id: "cus_2",
    details: {
      name: "Northlight Studio",
      contact: "Tom Beck",
      email: "hello@northlight.example",
      terms: "30",
      address: { line1: "9 Quay Road", line2: "Unit 4", city: "Bristol", region: "Avon", postcode: "BS1 4XJ", country: "GB" },
    },
  },
]);

async function save(id: string, details: CustomerValues): Promise<Result<Customer, "email">> {
  await respond(undefined);
  const others = customers.get().filter((customer) => customer.id !== id);
  if (others.some((other) => other.details.email.toLowerCase() === details.email.toLowerCase())) {
    return { ok: false, field: "email", message: "Another customer uses this email" };
  }
  const customer = { id, details };
  const exists = others.length < customers.get().length;
  customers.set(
    exists ? customers.get().map((other) => (other.id === id ? customer : other)) : [...customers.get(), customer],
  );
  return { ok: true, data: customer };
}

export async function getCustomer(id: string): Promise<Customer> {
  const customer = customers.get().find((other) => other.id === id);
  if (!customer) throw new Error("No customer " + id);
  return customer;
}

/** Refuses an email that another customer has. */
export const createCustomer = (details: CustomerValues) => save(`cus_${customers.get().length + 1}`, details);

/** Refuses an email that another customer has. */
export const updateCustomer = (id: string, details: CustomerValues) => save(id, details);
