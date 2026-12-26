import { describe, expectTypeOf, it } from "vitest";
import { each } from "../fields/each.js";
import { field, validate } from "../fields/field.js";
import type { KeyedRows, RowFieldHandle } from "../fields/keyed-rows.js";
import type { Row } from "../fields/rows.js";
import { validateWith } from "../validation/dependencies.js";
import { define } from "./define.js";
import type { InputOf, OutputOf, PropsOf, ResultOf } from "./definition.js";
import { configOption, type ConfigOption } from "./extension.js";
import { pipe } from "./pipe.js";
import { withFields } from "./with-fields.js";
import { withRows } from "./with-rows.js";
import { type ValidatedDefine, withValidation } from "./with-validation.js";

interface Label extends ConfigOption {
  readonly label?: (values: this["~form"]["input"]) => string;
}

describe("withValidation", () => {
  const defineChecked = withValidation(withRows(withFields(configOption<Label>("label")(define))));
  const required = validate((value: string) => (value ? undefined : { message: "Required" }));
  const tags = each({ id: field(""), weight: field(1) }, { keyOf: ({ id }) => id });
  const members = each({ id: field(""), name: field("", required), tags }, { keyOf: ({ id }) => id });

  it("keeps the types of the fields, props, options, result and rows", () => {
    const team = defineChecked((props: { title: string }) => ({
      fields: { title: field(""), members },
      defaultValues: { title: props.title },
      label: (values) => values.title,
      onSubmit: async (values, ctx) => {
        expectTypeOf(values).toEqualTypeOf<InputOf<typeof team>>();
        expectTypeOf(ctx.props).toEqualTypeOf<{ title: string }>();
        return values.members.length;
      },
    }));
    type Member = { id: string; name: string; tags: { id: string; weight: number }[] };
    expectTypeOf<InputOf<typeof team>>().toEqualTypeOf<{ title: string; members: Member[] }>();
    expectTypeOf<OutputOf<typeof team>>().toEqualTypeOf<InputOf<typeof team>>();
    expectTypeOf<PropsOf<typeof team>>().toEqualTypeOf<{ title: string }>();
    expectTypeOf<ResultOf<typeof team>>().toEqualTypeOf<number>();
    const useRow = (row: Row) => {
      const { rows } = team["~mount"]({ title: "Lab" }).form;
      expectTypeOf(rows("members").field(row, "name")).toEqualTypeOf<RowFieldHandle<string>>();
      expectTypeOf(rows("members").rows(row, "tags")).toEqualTypeOf<KeyedRows<{ id: string; weight: number }>>();
      // @ts-expect-error title has no rows
      rows("title");
    };
    expectTypeOf(useRow).toBeFunction();
  });

  it("composes in a pipe, last, and needs the rows", () => {
    expectTypeOf(pipe(define, withFields, withRows, withValidation)).toEqualTypeOf(withValidation(withRows(withFields(define))));
    expectTypeOf(defineChecked).toExtend<ValidatedDefine<Label & ConfigOption>>();
    // @ts-expect-error define takes no fields
    withValidation(define);
    // @ts-expect-error the rows come first
    withRows(withValidation(withFields(define)));
    // @ts-expect-error fields is required
    defineChecked({ defaultValues: { name: "" } });
  });

  it("refuses a check that reads a field which isn't beside it", () => {
    const matches = validateWith(["name"], (value: string, { name }: { name: string }) => (value === name ? undefined : { message: "Different" }));
    const form = defineChecked({ fields: { rows: each({ name: field(""), again: field("", matches) }) } });
    expectTypeOf<InputOf<typeof form>>().toEqualTypeOf<{ rows: { name: string; again: string }[] }>();
    // @ts-expect-error the row has no name
    defineChecked({ fields: { rows: each({ again: field("", matches) }) } });
  });
});
