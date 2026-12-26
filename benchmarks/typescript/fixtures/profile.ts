// 8 fields shared by defaults.tsx and defaults-registered.tsx, so the two differ only in how they render.
import type { Plan } from "./options.js";

export interface Profile {
  readonly name: string;
  readonly email: string;
  readonly age: number;
  readonly newsletter: boolean;
  readonly plan: Plan;
  readonly address: {
    readonly street: string;
    readonly city: string;
    readonly postcode: string;
  };
}

export const profileDefaults: Profile = {
  name: "",
  email: "",
  age: 0,
  newsletter: false,
  plan: "free",
  address: {
    street: "",
    city: "",
    postcode: "",
  },
};
