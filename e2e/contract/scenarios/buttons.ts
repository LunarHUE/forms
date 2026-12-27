import { scenario } from "../scenario.js";

/** What each way to submit passes to `onSubmit`. */
export type ButtonAction = "publish" | "draft" | "review" | "fallback";

const title = "Post";

/** A form whose submit buttons pass typed arguments. `submit` needs one, so there is a fallback. */
export const buttonsScenario = {
  ...scenario("buttons", "Typed submit buttons", { values: { Title: title } }),
  labels: {
    title: "Title",
    /** The form's default button. */
    publish: "Publish",
    draft: "Save draft",
    /** A button outside the `<form>`, tied to it by its `form` attribute. */
    review: "Send to review",
    /** Takes the arguments away from the publish button, which stays, and gives them back. */
    toggle: "Toggle publish",
  },
  definition: {
    defaultValues: { title },
    onSubmit: (value: { readonly title: string }, { intent }: { readonly intent: ButtonAction }): string => `${intent}: ${value.title}`,
  },
};
