import { createStore } from "./store";

export interface User {
  readonly name: string;
  readonly email: string;
}

/** Who is signed in. The API sets it, and the sidebar shows it. */
export const session = createStore<User | undefined>(undefined);
