import type { FormOf } from "@lunarhue/forms-solid";
import { createSignal } from "solid-js";
import type { MachineApi } from "./api.js";
import { type Conflict, mergeMachine, settleConflict } from "./conflicts.js";
import type { machineEditor } from "./editor.js";
import type { Machine } from "./fields.js";

export function createServerChanges(form: FormOf<typeof machineEditor>, refresh: MachineApi["refresh"]) {
  const [loading, setLoading] = createSignal(false);
  const [message, setMessage] = createSignal("");
  const [conflicts, setConflicts] = createSignal<readonly Conflict[]>([]);
  let machine: Machine | undefined;

  const load = async () => {
    setLoading(true);
    setMessage("Loading server changes…");
    try {
      machine = await refresh();
      setConflicts(mergeMachine(form, machine));
      setMessage("Server changes loaded.");
    } catch {
      setMessage("Could not load server changes. Your edits are still here. Try again.");
    }
    setLoading(false);
  };

  const settle = (conflict: Conflict, choice: "mine" | "theirs") => {
    if (machine) setConflicts(settleConflict(form, machine, conflicts(), conflict, choice));
  };

  return { loading, message, conflicts, load, settle };
}
