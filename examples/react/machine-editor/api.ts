import type { FormError } from "@lunarhue/forms-react";
import type { Machine } from "./fields.js";

/** Names use the row indexes of the submitted machine. */
export type SaveErrors = Partial<Record<`disks.${number}.partitions.${number}.mount`, FormError>>;

export interface MachineApi {
  readonly initial: Machine;
  /** Resolves to the errors of a refused machine, or to nothing once it is stored. */
  save(this: void, machine: Machine, signal: AbortSignal): Promise<SaveErrors | undefined>;
  refresh(this: void): Promise<Machine>;
}

const initial: Machine = {
  name: "db-01",
  region: "us-east",
  disks: [
    {
      id: "system",
      label: "System",
      partitions: [
        { id: "root", mount: "/", size: "40" },
        { id: "logs", mount: "/var/log", size: "20" },
      ],
    },
    { id: "data", label: "Data", partitions: [{ id: "postgres", mount: "/srv/postgres", size: "500" }] },
  ],
};

const latency = () => new Promise((resolve) => setTimeout(resolve, 1500));

/** Stands in for a server that holds one machine. */
export function createMachineApi(): MachineApi {
  let stored = initial;
  return {
    initial,
    async save(machine, signal) {
      await latency();
      signal.throwIfAborted();
      const errors: SaveErrors = {};
      for (const [diskIndex, disk] of machine.disks.entries()) {
        for (const [index, { mount }] of disk.partitions.entries()) {
          const name: keyof SaveErrors = `disks.${diskIndex}.partitions.${index}.mount`;
          if (mount === "/boot") errors[name] = { message: "/boot is reserved by the host" };
        }
      }
      if (Object.keys(errors).length > 0) return errors;
      stored = machine;
      return undefined;
    },
    async refresh() {
      await latency();
      // A colleague has moved the machine and relabelled its system disk.
      stored = {
        ...stored,
        region: "eu-west",
        disks: stored.disks.map((disk) => (disk.id === "system" ? { ...disk, label: "System (encrypted)" } : disk)),
      };
      return stored;
    },
  };
}
