import { pipe, withReject, withUI } from "@lunarhue/forms-react";
import { base, ui } from "./app-form";

/** For the account, customer, product and company forms. The server can refuse a field, such as an email that is taken. */
export const defineForm = pipe(base, withReject, withUI(ui));
