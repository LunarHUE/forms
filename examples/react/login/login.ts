import {
  define,
  field,
  fieldTiming,
  pipe,
  validate,
  withFields,
  withReject,
  withTimedValidation,
} from "@lunarhue/forms-react";
import { signIn } from "./server.js";

const required = (message: string) => validate((value: string) => (value ? undefined : { message }));
const emailFormat = validate((value: string) =>
  !value || /^\S+@\S+\.\S+$/.test(value) ? undefined : { message: "Enter an email like ada@example.com." },
);

const defineForm = pipe(define, withFields, withTimedValidation(fieldTiming({ on: "blur" })), withReject);

export const login = defineForm({
  fields: {
    email: field("", required("Enter your email."), emailFormat),
    password: field("", required("Enter your password.")),
  },
  onSubmit: async (credentials, { reject, signal }) => {
    const user = await signIn(credentials, signal);
    if (!user) return reject({ password: { message: "The email or password is incorrect." } });
    return user.name;
  },
});
