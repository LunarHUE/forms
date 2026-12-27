import { For, Show } from "solid-js";
import {
  createForm,
  createRows,
  define,
  each,
  field,
  type FormError,
  type FormOf,
  pipe,
  type TextFieldView,
  textProps,
  withFields,
  withRows,
  withUI,
} from "../index.js";
import { version } from "./solid.js";

// Two forms with keyed rows, and two controls for one field, for the DOM, server rendering and hydration tests.

function TextField(props: { readonly field: TextFieldView & { readonly errors: readonly FormError[] }; readonly label: string }) {
  return (
    <div>
      <label for={props.field.id}>{props.label}</label>
      <input {...textProps(props.field, { describedBy: props.field.descriptionId })} />
      <i id={props.field.descriptionId}>{props.label}</i>
      <Show when={props.field.errors.length > 0}><b id={props.field.errorId}>{props.field.errors[0]?.message}</b></Show>
    </div>
  );
}

const team = pipe(define, withFields, withRows, withUI({ fields: { TextField } }))({
  fields: { name: field("Ada"), members: each({ id: field(0), email: field("") }, { keyOf: ({ id }) => id }) },
  defaultValues: { members: [{ id: 1, email: "a" }, { id: 2, email: "b" }] },
});
export type TeamForm = FormOf<typeof team>;

function Team(props: { readonly onForm?: ((form: TeamForm) => void) | undefined }) {
  const form = createForm(team);
  props.onForm?.(form);
  const members = form.rows("members");
  const rows = createRows(members);
  return (
    <section>
      <form.TextField name="name" label="one" />
      <form.TextField name="name" label="two" />
      <For each={rows()}>{(row) => <form.TextField field={members.field(row, "email")} label="email" />}</For>
    </section>
  );
}

export function IdsApp(props: { readonly onForm?: (form: TeamForm) => void }) {
  return <main><Team onForm={props.onForm} /><Team onForm={props.onForm} /></main>;
}

/** The hydration keys of `main`, of each `section`, and of each field's `div` with the id Solid made for the field. */
const served = {
  "2": {
    main: "0",
    teams: [
      ["3", ["60", "4"], ["90", "7"], ["a020", "a00"], ["a120", "a10"]],
      ["e", ["h0", "f"], ["k0", "i"], ["l020", "l00"], ["l120", "l10"]],
    ],
  },
  "1.9": {
    main: "00",
    teams: [
      ["010", ["011010", "01100"], ["012010", "01200"], ["0130010", "013000"], ["0131010", "013100"]],
      ["020", ["021010", "02100"], ["022010", "02200"], ["0230010", "023000"], ["0231010", "023100"]],
    ],
  },
  "1.8": {
    main: "0-0",
    teams: [
      ["0-1-0", ["0-1-1-0-1-0", "0-1-1-0-0"], ["0-1-2-0-1-0", "0-1-2-0-0"], ["0-1-3-0-0-1-0", "0-1-3-0-0-0"], ["0-1-3-1-0-1-0", "0-1-3-1-0-0"]],
      ["0-2-0", ["0-2-1-0-1-0", "0-2-1-0-0"], ["0-2-2-0-1-0", "0-2-2-0-0"], ["0-2-3-0-0-1-0", "0-2-3-0-0-0"], ["0-2-3-1-0-1-0", "0-2-3-1-0-0"]],
    ],
  },
} as const;

const key = (value: string) => (version === "2" ? `_hk=${value}` : `data-hk="${value}"`);

function fieldHtml([div, solidId]: readonly [string, string], label: string, value: string): string {
  const id = `field-${solidId}`;
  return (
    `<div ${key(div)}><label for="${id}">${label}</label><input id="${id}" value="${value}" aria-describedby="${id}---description" />` +
    `<i id="${id}---description">${label}</i><!--$--><!--/--></div>`
  );
}

const { main, teams } = served[version];

/** What the server renders for `IdsApp`. The server test checks it, and the hydration test hydrates it. */
export const idsHtml = `<main ${key(main)}>${teams
  .map(
    ([section, one, two, first, second]) =>
      `<!--$--><section ${key(section)}><!--$-->${fieldHtml(one, "one", "Ada")}<!--/--><!--$-->${fieldHtml(two, "two", "Ada")}<!--/-->` +
      `<!--$-->${fieldHtml(first, "email", "a")}${fieldHtml(second, "email", "b")}<!--/--></section><!--/-->`,
  )
  .join("")}</main>`;
