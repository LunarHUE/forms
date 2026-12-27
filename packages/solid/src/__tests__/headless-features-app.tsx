import { For } from "solid-js";
import {
  createFieldState,
  createForm,
  createRows,
  createTextRef,
  define,
  each,
  field,
  pipe,
  type Row,
  validate,
  withFeature,
  withFields,
  withRows,
  withValidation,
} from "../index.js";
import { version } from "./solid.js";

// Forms with a resource, for the server rendering and hydration tests of
// `createForm`. The second one edits keyed rows.

/** The setup of a feature that logs what its resource does, and calls `greet` as it starts. */
function greeter(log: string[], greet: () => void, onConnect: (start: () => () => void) => unknown) {
  log.push("setup");
  onConnect(() => {
    log.push("start");
    greet();
    return () => void log.push("stop");
  });
}

const definition = define({ defaultValues: { name: "Ada" } });

/** Logs what its resource does. The resource writes "Grace" as soon as it starts. */
export function GreetingApp(props: { readonly log: string[] }) {
  const { log } = props;
  const form = createForm(
    withFeature(definition, "greeter", ({ field: handleOf }, onConnect) => greeter(log, () => { handleOf("name").setValue("Grace"); }, onConnect)),
  );
  const name = createFieldState(form.field("name"));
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

export interface RosterProps {
  /** Gets what the form's resource does. */
  readonly log: string[];
  readonly onForm: (form: RosterForm) => void;
  /** Called with 1 when a row subscribes and with -1 when it stops. */
  readonly onLive: (change: 1 | -1) => void;
  readonly onSubmit: (values: { people: Person[] }) => Promise<string>;
}

const createRoster = ({ log, onSubmit }: Pick<RosterProps, "log" | "onSubmit">) =>
  createForm(
    withFeature(
      pipe(define, withFields, withRows, withValidation)({ fields: rosterFields, defaultValues: { people: roster }, onSubmit }),
      "greeter",
      (_form, onConnect) => greeter(log, () => {}, onConnect),
    ),
  );

/** The roster's form, as the tests get it. */
export type RosterForm = ReturnType<typeof createRoster>;

interface PersonRowProps extends Pick<RosterProps, "onLive"> {
  readonly form: RosterForm;
  readonly row: Row;
  readonly index: number;
}

function PersonRow(props: PersonRowProps) {
  const { form, row, onLive } = props;
  const rows = form.rows("people");
  const nameHandle = rows.field(row, "name");
  const emailHandle = rows.field(row, "email");
  const subscribe: typeof emailHandle.subscribe = (listener) => {
    const stop = emailHandle.subscribe(listener);
    onLive(1);
    return () => {
      onLive(-1);
      stop();
    };
  };
  const name = createFieldState(nameHandle);
  const email = createFieldState({ ...emailHandle, subscribe });
  const error = () => email().errors[0]?.message;
  // Handlers read the form, not `props.index`, which Solid 2 updates only after a flush.
  const indexNow = () => rows.get().rows.indexOf(row);
  const nameRef = createTextRef(nameHandle);
  const emailRef = createTextRef(emailHandle);
  // From the row, not the index, so a label keeps its input when the row moves.
  const id = `roster-${row.id}`;
  return (
    <li>
      <label for={`${id}-name`}>{`Name ${props.index + 1}`}</label>
      <input ref={nameRef} id={`${id}-name`} value={name().value} onInput={(event) => nameHandle.setValue(event.currentTarget.value)} />
      <label for={`${id}-email`}>{`Email ${props.index + 1}`}</label>
      <input
        ref={emailRef}
        id={`${id}-email`}
        value={email().value}
        aria-invalid={error() ? "true" : undefined}
        aria-describedby={error() ? `${id}-error` : undefined}
        onInput={(event) => emailHandle.setValue(event.currentTarget.value)}
      />
      <span id={`${id}-error`}>{error() ?? ""}</span>
      <button type="button" aria-label={`Move person ${props.index + 1} up`} onClick={() => rows.move(row, indexNow() - 1)}>Up</button>
      <button type="button" aria-label={`Move person ${props.index + 1} down`} onClick={() => rows.move(row, indexNow() + 1)}>Down</button>
      <button type="button" aria-label={`Remove person ${props.index + 1}`} onClick={() => rows.remove(row)}>Remove</button>
    </li>
  );
}

/** Edits, moves and removes people by their row. */
export function RosterApp(props: RosterProps) {
  const { onForm, onLive } = props;
  const form = createRoster(props);
  onForm(form);
  const rows = createRows(form.rows("people"));
  return (
    <ul aria-label="People">
      <For each={rows()}>{(row, index) => <PersonRow form={form} row={row} index={index()} onLive={onLive} />}</For>
    </ul>
  );
}

/** The hydration keys of the list and of each row, by Solid version. */
const rosterKeys = {
  "2": { list: "_hk=3", row: (index: number) => `_hk=4${index}0` },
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
