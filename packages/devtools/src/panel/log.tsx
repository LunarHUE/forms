/** @jsxImportSource preact */
import type { WriteRecord } from "@lunarhue/forms-core";
import type { JSX } from "preact";
import type { FormEntry, LoggedSubmission, LoggedTransaction, LoggedWrite, MountedEntry, MountedSubmission, MountedTransaction } from "../hook.js";
import { empty, scroll } from "./classes.js";
import { useFrame } from "./frame.js";
import { causeText, changeOf, clock, preview, readError } from "./values.js";

/** A write or a submission, as the Log lists them. */
type Item = { readonly kind: "write"; readonly logged: LoggedWrite } | { readonly kind: "submission"; readonly logged: LoggedSubmission };

/** The form's writes and submissions in one list, newest first. They share the form's `seq` counter. */
export function logItems(entry: FormEntry): Item[] {
  const items: Item[] = [
    ...entry.writes.items.map((logged) => ({ kind: "write" as const, logged })),
    ...entry.submissions.items.map((logged) => ({ kind: "submission" as const, logged })),
  ];
  // A copy, sorted in place: `toSorted` is past the ES2020 the package targets.
  // oxlint-disable-next-line unicorn/no-array-sort
  return items.sort((a, b) => b.logged.seq - a.logged.seq);
}

/** What a write did, in a few words. */
export function writeSummary(record: WriteRecord): string {
  switch (record.type) {
    case "value":
      return record.before === undefined ? preview(record.after) : `${preview(record.before)} → ${preview(record.after)}`;
    case "insert":
      return `row ${record.index} added`;
    case "remove":
      return `row ${record.index} removed`;
    case "move":
      return `row ${record.from} moved to ${record.to}`;
    default:
      return `${record.type} ${record.before} → ${record.after}`;
  }
}

const logItem = "log-item grid grid-cols-[36px_minmax(0,1fr)_auto] gap-3 py-1 px-4";

/** The sequence number and the cause on either side of an item. */
const side = "font-sans text-xs/5 text-muted";

interface SubmissionItemProps {
  readonly logged: LoggedSubmission | MountedSubmission;
  /** What it says beside a status that needs explaining. */
  readonly note: string;
}

function SubmissionItem({ logged: { seq, status }, note }: SubmissionItemProps): JSX.Element {
  const failed = status === "invalid" || status === "rejected" || status === "failed" || status === "aborted";
  return (
    <li class={logItem} data-seq={seq}>
      <span class={side}>{`#${seq}`}</span>
      <span>
        submit <span class={failed ? "text-error" : status === "succeeded" ? "" : "text-muted"}>{status}</span>
      </span>
      <span class={side}>{note}</span>
    </li>
  );
}

export interface LogProps {
  readonly entry: FormEntry;
}

/** The Log tab: the form's writes and submissions, newest first, with each write's cause. */
export function Log({ entry }: LogProps): JSX.Element {
  const items = logItems(entry);
  // Writes push onto the ring, and a submission's status changes in place.
  useFrame(() => [entry.writes.items.length, entry.writes.items[entry.writes.items.length - 1], ...entry.submissions.items.map((logged) => logged.status)]);
  if (items.length === 0) return <p class={empty}>No writes or submissions yet. The log starts when the panel turns on.</p>;
  return (
    <ol class={`${scroll} m-0 py-2 px-0 list-none`} aria-label="Log">
      {items.map((item) => {
        if (item.kind === "submission") {
          return <SubmissionItem key={item.logged.seq} logged={item.logged} note={item.logged.status === "aborted" ? "reset during submit" : ""} />;
        }
        const { seq, at, record } = item.logged;
        const name = entry.store.getSnapshot(record.path).name;
        return (
          <li key={seq} class={logItem} data-seq={seq} data-tip={clock(at)}>
            <span class={side}>{`#${seq}`}</span>
            <span class="flex flex-col min-w-0">
              <span>{name === "" ? "(form)" : name}</span>
              <span class="text-muted truncate">{writeSummary(record)}</span>
            </span>
            <span class={side}>{causeText(record.cause)}</span>
          </li>
        );
      })}
    </ol>
  );
}

type Patch = MountedTransaction["patches"][number];

/** A field's errors as their messages. */
const errorsText = (errors: unknown) => (Array.isArray(errors) && errors.length > 0 ? errors.map((error) => readError(error).text).join(", ") : "none");

/** A patch as the field it names and what changed there. */
export function patchSummary({ member, key, before, after }: Patch): readonly [name: string, change: string] {
  if (member === "errors" || member === "issues") return [`${member} ${key}`, `${errorsText(before)} → ${errorsText(after)}`];
  // A flag that is off may also be missing.
  if (member === "dirty" || member === "touched") return [`${member} ${key}`, `${before === true} → ${after === true}`];
  const change = changeOf(before, after);
  return [`${member === "values" ? "" : `${member} `}${key}${change.path}`, `${preview(change.before)} → ${preview(change.after)}`];
}

/** The most patches one item lists. A reset can have several for every field. */
const patchCap = 8;

const submissionNotes: Partial<Record<MountedSubmission["status"], string>> = {
  aborted: "form reset, cancelled or disposed",
  unseen: "submitted again first",
};

export interface MountedLogProps {
  readonly entry: MountedEntry;
}

/** The Log tab of a mounted 0.3 form: its transactions and submissions, newest first. */
export function MountedLog({ entry }: MountedLogProps): JSX.Element {
  // The last items too, since a full ring keeps its length.
  useFrame(() => {
    const [{ items: commits }, { items: submits }] = [entry.transactions, entry.submissions];
    return [commits.length, commits[commits.length - 1], submits[submits.length - 1], ...submits.map(({ status }) => status)];
  });
  const transactions = entry.transactions.items;
  const submissions = entry.submissions.items;
  if (transactions.length === 0 && submissions.length === 0)
    return <p class={empty}>No transactions or submissions yet. A mounted form logs while it is connected and its devtools are enabled.</p>;
  // oxlint-disable-next-line unicorn/no-array-sort
  const items: (LoggedTransaction | MountedSubmission)[] = [...transactions, ...submissions].sort((a, b) => b.seq - a.seq);
  return (
    <ol class={`${scroll} m-0 py-2 px-0 list-none`} aria-label="Log">
      {items.map((item) =>
        "transaction" in item ? <TransactionItem key={item.seq} logged={item} /> : <SubmissionItem key={item.seq} logged={item} note={submissionNotes[item.status] ?? ""} />,
      )}
    </ol>
  );
}

interface TransactionItemProps {
  readonly logged: LoggedTransaction;
}

function TransactionItem({ logged: { seq, at, transaction } }: TransactionItemProps): JSX.Element {
  const { patches, origin } = transaction;
  return (
    <li class={logItem} data-seq={seq} data-tip={clock(at)}>
      <span class={side}>{`#${seq}`}</span>
      <span class="flex flex-col min-w-0">
        {patches.slice(0, patchCap).map((patch) => {
          const [name, change] = patchSummary(patch);
          return (
            <span key={`${patch.member} ${patch.key}`} class="truncate">
              {name} <span class="text-muted">{change}</span>
            </span>
          );
        })}
        {patches.length > patchCap ? <span class="text-muted">{`and ${patches.length - patchCap} more`}</span> : null}
      </span>
      {/* The origin is an object without a name. It says only that a feature wrote this, such as an undo. */}
      <span class={side}>{origin ? "feature" : ""}</span>
    </li>
  );
}
