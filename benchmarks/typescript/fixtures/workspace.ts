// 48 fields shared by large.tsx and large-registered.tsx, so the two differ only in how they render.
import type { Language, Plan } from "./options.js";

export interface Workspace {
  readonly company: {
    readonly legalName: string;
    readonly displayName: string;
    readonly website: string;
    readonly industry: string;
    readonly taxId: string;
    readonly employees: number;
    readonly founded: number;
    readonly plan: Plan;
  };
  readonly contact: {
    readonly firstName: string;
    readonly lastName: string;
    readonly email: string;
    readonly phone: string;
    readonly jobTitle: string;
    readonly extension: number;
    readonly primary: boolean;
    readonly language: Language;
  };
  readonly billing: {
    readonly recipient: string;
    readonly street: string;
    readonly unit: string;
    readonly city: string;
    readonly region: string;
    readonly postcode: string;
    readonly floor: number;
    readonly residential: boolean;
  };
  readonly shipping: {
    readonly recipient: string;
    readonly street: string;
    readonly unit: string;
    readonly city: string;
    readonly region: string;
    readonly postcode: string;
    readonly floor: number;
    readonly residential: boolean;
  };
  readonly payment: {
    readonly cardholder: string;
    readonly reference: string;
    readonly purchaseOrder: string;
    readonly invoiceEmail: string;
    readonly netDays: number;
    readonly creditLimit: number;
    readonly autoPay: boolean;
    readonly plan: Plan;
  };
  readonly preferences: {
    readonly timezone: string;
    readonly theme: string;
    readonly signature: string;
    readonly pageSize: number;
    readonly digestHour: number;
    readonly newsletter: boolean;
    readonly productNews: boolean;
    readonly language: Language;
  };
}

export const workspaceDefaults: Workspace = {
  company: {
    legalName: "",
    displayName: "",
    website: "",
    industry: "",
    taxId: "",
    employees: 0,
    founded: 0,
    plan: "free",
  },
  contact: {
    firstName: "",
    lastName: "",
    email: "",
    phone: "",
    jobTitle: "",
    extension: 0,
    primary: false,
    language: "en",
  },
  billing: {
    recipient: "",
    street: "",
    unit: "",
    city: "",
    region: "",
    postcode: "",
    floor: 0,
    residential: false,
  },
  shipping: {
    recipient: "",
    street: "",
    unit: "",
    city: "",
    region: "",
    postcode: "",
    floor: 0,
    residential: false,
  },
  payment: {
    cardholder: "",
    reference: "",
    purchaseOrder: "",
    invoiceEmail: "",
    netDays: 0,
    creditLimit: 0,
    autoPay: false,
    plan: "free",
  },
  preferences: {
    timezone: "",
    theme: "",
    signature: "",
    pageSize: 0,
    digestHour: 0,
    newsletter: false,
    productNews: false,
    language: "en",
  },
};
