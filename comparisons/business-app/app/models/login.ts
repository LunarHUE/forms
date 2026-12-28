import * as v from "valibot";
import { email } from "./common";

export const loginSchema = v.object({
  email,
  password: v.pipe(v.string(), v.nonEmpty("Enter your password")),
});

export type LoginValues = v.InferInput<typeof loginSchema>;

export const emptyLogin: LoginValues = { email: "", password: "" };
