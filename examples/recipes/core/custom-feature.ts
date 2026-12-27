// Add your own API to each mounted form. This one warns before the page
// unloads with unsaved edits, and adds `form.unsaved.check()`.
import { define, field, pipe, withFeature, withFields } from "@lunarhue/forms-core";

const defineForm = pipe(define, withFields);

const note = defineForm({
  fields: { title: field(""), text: field("") },
});

export const guardedNote = withFeature(note, "unsaved", (form, onConnect) => {
  const check = () => Object.values(form.get().dirty).some(Boolean);

  // Setup also runs on the server, so touch the browser only once connected.
  const warn = (event: BeforeUnloadEvent) => {
    if (check()) event.preventDefault();
  };
  onConnect(() => {
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  });

  return { check };
});
