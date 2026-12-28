import type { FormOf } from "@lunarhue/forms-react";
import { useState } from "react";
import type { MachineApi } from "./api.js";
import { type Conflict, mergeMachine, settleConflict } from "./conflicts.js";
import type { machineEditor } from "./editor.js";
import type { Machine } from "./fields.js";

export function useServerChanges(form: FormOf<typeof machineEditor>, refresh: MachineApi["refresh"]) {
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [machine, setMachine] = useState<Machine>();
  const [conflicts, setConflicts] = useState<readonly Conflict[]>([]);

  const load = async () => {
    setLoading(true);
    setMessage("Loading server changes…");
    try {
      const incoming = await refresh();
      setConflicts(mergeMachine(form, incoming));
      setMachine(incoming);
      setMessage("Server changes loaded.");
    } catch {
      setMessage("Could not load server changes. Your edits are still here. Try again.");
    }
    setLoading(false);
  };

  const settle = (conflict: Conflict, choice: "mine" | "theirs") => {
    if (machine) setConflicts(settleConflict(form, machine, conflicts, conflict, choice));
  };

  return { loading, message, conflicts, load, settle };
}
