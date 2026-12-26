// The two forms the benchmark measures, on the public 0.2 core API. Both have
// the same leaves, `name` and `value`, and the same rule, so the row count is
// the only difference between them.

/** The leaves of `item` that break the rule, as Standard Schema issues. */
const missingName = (item, path) => (item.name === "" ? [{ message: "Required", path: [...path, "name"] }] : []);

const row = (index) => ({ name: `row-${index}`, value: "" });

const shapes = {
  simple: {
    leaves: 2,
    defaults: () => row(0),
    check: (value) => missingName(value, []),
    names: (value) => [value.name],
    // The handles of the objects that hold a `name` and a `value`.
    groups: (root) => [root],
  },
  "100 rows": {
    leaves: 200,
    defaults: () => ({ rows: Array.from({ length: 100 }, (_, index) => row(index)) }),
    check: (value) => value.rows.flatMap((item, index) => missingName(item, ["rows", index])),
    names: (value) => value.rows.map((item) => item.name),
    groups: (root) => {
      const list = root.at("rows");
      return list.peek().keys.map((key) => list.item(key));
    },
  },
};

/**
 * The fixtures for a built core package. `counts` goes up when the package
 * calls into a form, so each case can check that the work it timed happened.
 */
export function createFixtures({ createFormsCore }) {
  return Object.entries(shapes).map(([name, shape]) => {
    const counts = { schema: 0, submit: 0, listener: 0 };
    const schema = {
      "~standard": {
        version: 1,
        vendor: "bench",
        validate(value) {
          counts.schema++;
          const issues = shape.check(value);
          return issues.length > 0 ? { issues } : { value };
        },
      },
    };
    // The default "blur" timing, so a plain edit runs no validation.
    const Form = createFormsCore({ validate: "blur" }).define({
      schema,
      defaultValues: shape.defaults(),
      onSubmit(value) {
        counts.submit++;
        return shape.names(value).length;
      },
    });

    /** Makes a store and gives every leaf the one listener and first read a bound input would. */
    const mount = () => {
      const store = Form.createStore({ id: "bench" });
      const stops = [];
      let first;
      for (const group of shape.groups(store.root)) {
        for (const key of ["name", "value"]) {
          const field = group.at(key);
          first ??= field;
          store.getSnapshot(field.path);
          stops.push(
            store.subscribe(field.path, () => {
              store.getSnapshot(field.path);
              counts.listener++;
            }),
          );
        }
      }
      return {
        store,
        first,
        leaves: stops.length,
        unmount() {
          for (const stop of stops) stop();
        },
      };
    };

    return { name, leaves: shape.leaves, names: shape.names, counts, mount };
  });
}
