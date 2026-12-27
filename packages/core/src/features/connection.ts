import { misuse } from "../misuse.js";
import { feature } from "./feature.js";

/** What a form with the `connection` feature has under that name. */
export interface Connection {
  /**
   * Adds a resource that runs only while the form is connected. `start`
   * acquires it and returns the function that releases it, as a `subscribe`
   * does. It runs on every `connect`, or at once on a connected form, so keep
   * state that must outlive a disconnect outside it. If it throws at once, the
   * resource isn't added.
   *
   * Returns a function that removes the resource, and stops it first if it
   * runs. Give that to `onCleanup`. Throws once the form is disposed.
   */
  add(this: void, start: () => () => void): () => void;
  /**
   * Starts every resource, first added first. If one throws, those that run
   * are stopped again and the error is thrown, so a later call can try again.
   * Does nothing while connected, nor once the form is disposed.
   */
  connect(this: void): void;
  /**
   * Stops every resource, last added first, and keeps them for the next
   * `connect`. A throw doesn't stop the rest. Once all are stopped, the first
   * error is thrown. The form, its state and its submission stay as they are.
   */
  disconnect(this: void): void;
}

interface Resource {
  readonly start: () => () => void;
  stop?: () => void;
  running?: boolean;
  removed?: boolean;
}

function createConnection() {
  let resources: Resource[] = [];
  let connected = false;
  let disposed = false;
  let settling = false;

  /**
   * Starts and stops resources one at a time until all are as they should be.
   * A call made by a `start` or a `stop` only changes what should be, and the
   * outer call goes on from there, so no resource runs twice at once.
   */
  const settle = (adding?: Resource) => {
    if (settling) return;
    settling = true;
    let thrown: { readonly error: unknown } | undefined;
    let failed = false;
    const shouldRun = (resource: Resource) => connected && !failed && !resource.removed;
    for (;;) {
      const extra = resources.filter((resource) => resource.running && !shouldRun(resource)).pop();
      const next = extra ?? resources.find((resource) => !resource.running && shouldRun(resource));
      if (!next) break;
      try {
        if (extra) {
          // Cleared first, so one that throws isn't called again, and a
          // disconnected form doesn't hold on to what it released.
          const { stop } = extra;
          extra.running = false;
          delete extra.stop;
          stop?.();
        } else {
          const { start } = next;
          next.stop = start();
          next.running = true;
        }
      } catch (error) {
        thrown ??= { error };
        // Its `add` throws, so nobody could remove it.
        if (adding) adding.removed = true;
        if (!extra && next !== adding) failed = true;
      }
    }
    resources = resources.filter((resource) => !resource.removed);
    if (failed) connected = false;
    settling = false;
    if (thrown) throw thrown.error;
  };

  const turn = (on: boolean) => {
    connected = on && !disposed;
    settle();
  };
  const connection: Connection = {
    add(start) {
      if (disposed) throw misuse("A feature can't add a resource after its form is disposed.");
      const resource: Resource = { start };
      resources.push(resource);
      settle(resource);
      return () => {
        resource.removed = true;
        settle();
      };
    },
    connect: () => { turn(true); },
    disconnect: () => { turn(false); },
  };
  const dispose = () => {
    disposed = true;
    turn(false);
  };
  return { connection, dispose };
}

/**
 * Lets the form's owner stop and restart what its features hold, without
 * making the form again. Setups run once, so the form, its handles and every
 * feature's API stay the same. A form starts disconnected. Whoever mounted it
 * calls `connect`, so an instance that React renders and drops starts nothing.
 *
 * It is a feature so that only forms with such resources bundle it. Features
 * that hold one require it by name:
 *
 * ```ts
 * const autosave = feature({
 *   name: "autosave",
 *   requires: ["connection"],
 *   setup({ form, onCleanup }: FeatureContext<{ connection: Connection }>, text: Text) {
 *     onCleanup(form.connection.add(() => text.subscribe(save)));
 *   },
 * });
 * const plan = pipe(base, connection(), autosave(text));
 * ```
 *
 * Disposing the form stops everything for good.
 */
export const connection = /* @__PURE__ */ feature({
  name: "connection",
  setup({ onCleanup }): Connection {
    const { connection: api, dispose } = createConnection();
    onCleanup(dispose);
    return api;
  },
});
