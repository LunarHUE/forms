import { For } from "solid-js";
import { defineForm } from "../../../core/src/define/definition.js";
import { fieldRows } from "../../../core/src/define/field-rows.js";
import { pipe } from "../../../core/src/define/pipe.js";
import { withFields } from "../../../core/src/define/with-fields.js";
import { withOutput } from "../../../core/src/define/with-output.js";
import { connection, type Connection } from "../../../core/src/features/connection.js";
import { feature, type FeatureContext } from "../../../core/src/features/feature.js";
import { each } from "../../../core/src/fields/each.js";
import { field, validate } from "../../../core/src/fields/field.js";
import type { Row } from "../../../core/src/fields/rows.js";
import { createSubmissionEngine } from "../../../core/src/submission/engine.js";
import { createFieldsForm, createHeadlessForm, createRowList, createRowsSource, createSource, createTextRef, type SolidRowsForm } from "./headless-form.js";
import { version } from "./solid.js";

// Forms with a resource, for the server rendering and hydration tests of
// headless-form.ts. The second one edits keyed rows.

const greeter = feature({
  name: "greeter",
  requires: ["connection"],
  setup({ form, onCleanup }: FeatureContext<{ connection: Connection }>, log: string[], greet: () => void) {
    log.push("setup");
    onCleanup(() => void log.push("cleanup"));
    onCleanup(form.connection.add(() => {
      log.push("start");
      greet();
      return () => void log.push("stop");
    }));
  },
});

const definition = defineForm({ defaultValues: { name: "Ada" } });

/** Logs what its resource does. The resource writes "Grace" as soon as it starts. */
export function GreetingApp(props: { readonly log: string[] }) {
  const { log } = props;
  const form = createHeadlessForm({
    definition,
    engine: createSubmissionEngine,
    features: (plan, given) => pipe(plan, connection(), greeter(log, () => { given.field("name").setValue("Grace"); })),
  });
  const name = createSource(form.field("name"));
  // Its hydration key counts what the form took, so both sides must take the same.
  return <output>{name().value}</output>;
}

/** What the server renders for `GreetingApp`. The server test checks it, and the hydration test hydrates it. */
export const greetingHtml = {
  "2": '<output _hk=1>Ada</output>',
  "1.9": '<output data-hk="00">Ada</output>',
  "1.8": '<output data-hk="0-0">Ada</output>',
}[version];

/** A person in the roster. */
export interface Person {
  readonly id: number;
  readonly name: string;
  readonly email: string;
}

const people = each(
  {
    id: field(0),
    name: field(""),
    email: field("", validate((value: string) => (value ? undefined : { message: "Enter an email" }))),
  },
  { keyOf: ({ id }) => id },
);
const rosterFields = { people };

/** The people the roster starts with. */
export const roster: Person[] = [
  { id: 1, name: "Ada", email: "ada@example.com" },
  { id: 2, name: "Grace", email: "grace@example.com" },
  { id: 3, name: "Alan", email: "alan@example.com" },
];

/** The roster's form, as the tests get it. */
export type RosterForm = SolidRowsForm<typeof rosterFields, string>;

export interface RosterProps {
  /** Gets what the form's resource does. */
  readonly log: string[];
  readonly onForm: (form: RosterForm) => void;
  /** Called with 1 when a row subscribes and with -1 when it stops. */
  readonly onLive: (change: 1 | -1) => void;
  readonly onSubmit: (values: { people: Person[] }) => Promise<string>;
}

function PersonRow(props: Pick<RosterProps, "onLive"> & { readonly form: RosterForm; readonly row: Row }) {
  const { form, row, onLive } = props;
  const rows = form.rows("people");
  const handle = form.field("people");
  const subscribe: typeof handle.subscribe = (listener) => {
    const stop = handle.subscribe(listener);
    onLive(1);
    return () => {
      onLive(-1);
      stop();
    };
  };
  const state = createRowsSource({ ...handle, subscribe }, rows);
  const index = () => state().rows.indexOf(row);
  const person = () => state().value[index()];
  const error = () => state().errors.find(({ path }) => path?.[1] === index() && path[2] === "email")?.message;
  // Handlers read the form, not `state`. Solid 2 shows a write there only after a flush, so a second edit would undo the first.
  const indexNow = () => rows.get().rows.indexOf(row);
  const personNow = () => rows.get().items[indexNow()];
  const edit = (change: Partial<Person>) => {
    const now = personNow();
    if (now) rows.set(row, { ...now, ...change });
  };
  const nameRef = createTextRef({ get: () => personNow()?.name, edit: (name) => edit({ name }) });
  const emailRef = createTextRef({ get: () => personNow()?.email, edit: (email) => edit({ email }) });
  // From the row, not the index, so a label keeps its input when the row moves.
  const id = `roster-${row.id}`;
  return (
    <li>
      <label for={`${id}-name`}>{`Name ${index() + 1}`}</label>
      <input ref={nameRef} id={`${id}-name`} value={person()?.name ?? ""} onInput={(event) => edit({ name: event.currentTarget.value })} />
      <label for={`${id}-email`}>{`Email ${index() + 1}`}</label>
      <input
        ref={emailRef}
        id={`${id}-email`}
        value={person()?.email ?? ""}
        aria-invalid={error() ? "true" : undefined}
        aria-describedby={error() ? `${id}-error` : undefined}
        onInput={(event) => edit({ email: event.currentTarget.value })}
      />
      <span id={`${id}-error`}>{error() ?? ""}</span>
      <button type="button" aria-label={`Move person ${index() + 1} up`} onClick={() => rows.move(row, indexNow() - 1)}>Up</button>
      <button type="button" aria-label={`Move person ${index() + 1} down`} onClick={() => rows.move(row, indexNow() + 1)}>Down</button>
      <button type="button" aria-label={`Remove person ${index() + 1}`} onClick={() => rows.remove(row)}>Remove</button>
    </li>
  );
}

/** Edits, moves and removes people by their row. */
export function RosterApp(props: RosterProps) {
  const { log, onForm, onLive, onSubmit } = props;
  const form = createFieldsForm({
    definition: pipe(defineForm, withFields, withOutput)({
      fields: rosterFields,
      defaultValues: { people: roster },
      onSubmit,
    }),
    engine: createSubmissionEngine,
    rows: fieldRows(),
    features: (plan) => pipe(plan, connection(), greeter(log, () => {})),
  });
  onForm(form);
  const rows = createRowList(createRowsSource(form.field("people"), form.rows("people")));
  return (
    <ul aria-label="People">
      <For each={rows()}>{(row) => <PersonRow form={form} row={row} onLive={onLive} />}</For>
    </ul>
  );
}

/** The hydration keys of the list and of each row, by Solid version. */
const rosterKeys = {
  "2": { list: "_hk=1", row: (index: number) => `_hk=2${index}0` },
  "1.9": { list: 'data-hk="00"', row: (index: number) => `data-hk="01${index}0"` },
  "1.8": { list: 'data-hk="0-0"', row: (index: number) => `data-hk="0-1-${index}-0"` },
}[version];

/** What the server renders for `RosterApp`, used like `greetingHtml`. */
export const rosterHtml = `<ul ${rosterKeys.list} aria-label="People">${roster
  .map(({ name, email }, index) => {
    const id = `roster-k${index}`;
    const place = index + 1;
    return (
      `<li ${rosterKeys.row(index)}>` +
      `<label for="${id}-name">Name ${place}</label><input id="${id}-name" value="${name}">` +
      `<label for="${id}-email">Email ${place}</label><input id="${id}-email" value="${email}">` +
      `<span id="${id}-error"></span>` +
      `<button type="button" aria-label="Move person ${place} up">Up</button>` +
      `<button type="button" aria-label="Move person ${place} down">Down</button>` +
      `<button type="button" aria-label="Remove person ${place}">Remove</button></li>`
    );
  })
  .join("")}</ul>`;
